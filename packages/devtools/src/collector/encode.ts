// Turns any store value into plain JSON the panel can render, within a size budget.
//
// What JSON cannot say directly becomes a tagged node: `{ "~spice": tag, ...fields }`. A plain object that happens to
// own a `~spice` key is itself tagged (`object`), so a tag can never be forged by a value.

import { valueTagKey } from "@/brand";

export type EncodedValue =
  | null
  | boolean
  | number
  | string
  | readonly EncodedValue[]
  | { readonly [key: string]: EncodedValue };

export const tagKey = valueTagKey;

export interface EncodeResult {
  readonly value: EncodedValue;
  readonly truncated: boolean;
}

export interface EncodeOptions {
  /** Roughly the JSON length the result may reach. */
  readonly budget?: number;
  readonly maxDepth?: number;
}

const defaultBudget = 256 * 1024;
const defaultMaxDepth = 48;
// What a tagged node or punctuation costs against the budget, roughly.
const nodeCost = 16;

const tagged = (
  tag: string,
  fields: Record<string, EncodedValue> = {}
): EncodedValue => ({ [tagKey]: tag, ...fields });

const errorText = (error: unknown): string => {
  try {
    return String(error);
  } catch {
    return "unprintable error";
  }
};

const className = (value: object): string | null => {
  const prototype: unknown = Object.getPrototypeOf(value);
  if (
    typeof prototype !== "object" ||
    prototype === null ||
    prototype === Object.prototype
  ) {
    return null;
  }
  const constructor: unknown = Reflect.get(prototype, "constructor");
  return typeof constructor === "function" && constructor.name !== ""
    ? constructor.name
    : "anonymous";
};

class Encoder {
  truncated = false;
  #remaining: number;
  readonly #maxDepth: number;
  // Containers on the current path, so a cycle reports where it closes.
  readonly #path = new Map<object, string>();

  constructor(options: EncodeOptions) {
    this.#remaining = options.budget ?? defaultBudget;
    this.#maxDepth = options.maxDepth ?? defaultMaxDepth;
  }

  #spend(cost: number): boolean {
    if (cost > this.#remaining) {
      return false;
    }
    this.#remaining -= cost;
    return true;
  }

  #cut(fields: Record<string, EncodedValue>): EncodedValue {
    this.truncated = true;
    return tagged("truncated", fields);
  }

  /** Reads lazily so a throwing getter becomes an `unreadable` node in place. */
  encode(read: () => unknown, path: string, depth: number): EncodedValue {
    try {
      return this.#encode(read(), path, depth);
    } catch (error) {
      return tagged("unreadable", { error: errorText(error) });
    }
  }

  #encode(value: unknown, path: string, depth: number): EncodedValue {
    switch (typeof value) {
      case "string": {
        return this.#string(value);
      }
      case "number": {
        this.#spend(nodeCost);
        return Number.isFinite(value) && !Object.is(value, -0)
          ? value
          : tagged("number", {
              text: Object.is(value, -0) ? "-0" : String(value),
            });
      }
      case "boolean": {
        this.#spend(nodeCost);
        return value;
      }
      case "undefined": {
        this.#spend(nodeCost);
        return tagged("undefined");
      }
      case "bigint": {
        return this.#string(String(value), "bigint");
      }
      case "symbol": {
        this.#spend(nodeCost);
        return tagged("symbol", { text: value.description ?? null });
      }
      case "function": {
        this.#spend(nodeCost);
        return tagged("function", { name: value.name });
      }
      default: {
        return typeof value === "object" && value !== null
          ? this.#object(value, path, depth)
          : null;
      }
    }
  }

  #string(text: string, tag?: string): EncodedValue {
    if (this.#spend(text.length + 2)) {
      return tag === undefined ? text : tagged(tag, { text });
    }
    const head = text.slice(0, Math.max(0, this.#remaining - nodeCost));
    this.#remaining = 0;
    return this.#cut({ head, length: text.length });
  }

  #object(value: object, path: string, depth: number): EncodedValue {
    const closesAt = this.#path.get(value);
    if (closesAt !== undefined) {
      return tagged("cycle", { path: closesAt });
    }
    if (depth >= this.#maxDepth) {
      return this.#cut({ reason: "depth" });
    }
    if (value instanceof Date) {
      this.#spend(nodeCost * 2);
      const time = value.getTime();
      return tagged("date", {
        iso: Number.isNaN(time) ? null : value.toISOString(),
      });
    }
    if (value instanceof Error) {
      return tagged("error", {
        message: this.#string(value.message),
        name: value.name,
      });
    }
    this.#path.set(value, path);
    try {
      return this.#container(value, path, depth + 1);
    } finally {
      this.#path.delete(value);
    }
  }

  #container(value: object, path: string, depth: number): EncodedValue {
    if (Array.isArray(value)) {
      return this.#list(value, value.length, path, depth);
    }
    if (value instanceof Set) {
      return tagged("set", {
        values: this.#list(value, value.size, path, depth),
      });
    }
    if (value instanceof Map) {
      const pairs = Array.from(value, ([key, item]) => [key, item]);
      return tagged("map", {
        entries: this.#list(pairs, pairs.length, path, depth),
      });
    }
    const { fields, omitted } = this.#fields(value, path, depth);
    const name = className(value);
    const cut: Record<string, EncodedValue> = omitted === 0 ? {} : { omitted };
    if (name !== null) {
      return tagged("instance", { class: name, fields, ...cut });
    }
    return omitted > 0 || Object.hasOwn(value, tagKey)
      ? tagged("object", { fields, ...cut })
      : fields;
  }

  #list(
    items: Iterable<unknown>,
    size: number,
    path: string,
    depth: number
  ): EncodedValue {
    const encoded: EncodedValue[] = [];
    for (const item of items) {
      if (!this.#spend(nodeCost)) {
        encoded.push(this.#cut({ omitted: size - encoded.length }));
        break;
      }
      encoded.push(
        this.encode(() => item, `${path}[${encoded.length}]`, depth)
      );
    }
    return encoded;
  }

  #fields(
    value: object,
    path: string,
    depth: number
  ): { fields: Record<string, EncodedValue>; omitted: number } {
    const keys = Object.keys(value);
    const fields: Record<string, EncodedValue> = {};
    for (const [index, key] of keys.entries()) {
      if (!this.#spend(key.length + nodeCost)) {
        this.truncated = true;
        return { fields, omitted: keys.length - index };
      }
      fields[key] = this.encode(
        () => Reflect.get(value, key),
        `${path}.${key}`,
        depth
      );
    }
    return { fields, omitted: 0 };
  }
}

/** Encodes `value`; never throws, and `truncated` says whether anything was cut. */
export const encodeValue = (
  value: unknown,
  options: EncodeOptions = {}
): EncodeResult => {
  const encoder = new Encoder(options);
  const encoded = encoder.encode(() => value, "$", 0);
  return { truncated: encoder.truncated, value: encoded };
};

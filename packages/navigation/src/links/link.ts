export interface Link<P = unknown> {
  readonly entrypointId: string;
  readonly surface: string;
  readonly params: P;
}

interface Canonical {
  readonly text: string;
  readonly value: unknown;
}

const noParams: Canonical = Object.freeze({ text: "", value: undefined });

const isPlainRecord = (
  value: object
): value is Readonly<Record<string, unknown>> => {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

/**
 * Plain data in canonical form: sorted keys, `undefined` properties dropped (`undefined` array items become null),
 * `-0` as `0`, deep-frozen. Anything that has no stable text (non-finite numbers, symbols, class instances,
 * cycles) gives null.
 */
const canonical = (value: unknown, visiting: Set<object>): Canonical | null => {
  switch (typeof value) {
    case "string":
    case "boolean": {
      return { text: JSON.stringify(value), value };
    }
    case "number": {
      if (!Number.isFinite(value)) {
        return null;
      }
      const normalized = Object.is(value, -0) ? 0 : value;
      return { text: JSON.stringify(normalized), value: normalized };
    }
    case "object": {
      return value === null
        ? { text: "null", value }
        : canonicalObject(value, visiting);
    }
    default: {
      return null;
    }
  }
};

const canonicalObject = (
  value: object,
  visiting: Set<object>
): Canonical | null => {
  if (visiting.has(value) || Object.getOwnPropertySymbols(value).length > 0) {
    return null;
  }
  visiting.add(value);
  try {
    if (Array.isArray(value)) {
      const items: Canonical[] = [];
      for (const item of value) {
        const entry =
          item === undefined
            ? canonical(null, visiting)
            : canonical(item, visiting);
        if (entry === null) {
          return null;
        }
        items.push(entry);
      }
      return {
        text: `[${items.map((item) => item.text).join(",")}]`,
        value: Object.freeze(items.map((item) => item.value)),
      };
    }
    if (!isPlainRecord(value)) {
      return null;
    }
    const fields: [string, unknown][] = [];
    const texts: string[] = [];
    for (const key of Object.keys(value).toSorted()) {
      const field = value[key];
      if (field === undefined) {
        continue;
      }
      const entry = canonical(field, visiting);
      if (entry === null) {
        return null;
      }
      fields.push([key, entry.value]);
      texts.push(`${JSON.stringify(key)}:${entry.text}`);
    }
    return {
      text: `{${texts.join(",")}}`,
      value: Object.freeze(Object.fromEntries(fields)),
    };
  } finally {
    visiting.delete(value);
  }
};

// The canonical text of every link with plain-data params; a link without one (a Date param) has no identity.
const texts = new WeakMap<Link, string>();

/** A link-shaped value: links come back from storage and user code as plain objects too. */
export const isLink = (value: unknown): value is Link =>
  typeof value === "object" &&
  value !== null &&
  "entrypointId" in value &&
  typeof value.entrypointId === "string" &&
  "surface" in value &&
  typeof value.surface === "string" &&
  "params" in value;

/** Builds a frozen link, canonicalizing plain params (a link with other params keeps them as given, without text). */
export function createLink<P>(
  entrypointId: string,
  surface: string,
  params: P
): Link<P>;
export function createLink(
  entrypointId: string,
  surface: string,
  params: unknown
): Link {
  const form = params === undefined ? noParams : canonical(params, new Set());
  const link: Link = Object.freeze({
    entrypointId,
    params: form === null ? params : form.value,
    surface,
  });
  if (form !== null) {
    texts.set(
      link,
      `${surface}:${entrypointId}${form.text === "" ? "" : `?${form.text}`}`
    );
  }
  return link;
}

/**
 * The location text `<surface>:<entrypointId>[?<canonical JSON params>]`. Only links this package made have one
 * (a catalog's `link()`, `parseLocation`, the codecs): an object that merely looks like a link has no identity.
 */
export const locationText = (link: Link | null | undefined): string | null =>
  link === null || link === undefined ? null : (texts.get(link) ?? null);

/** Links are equal when they are the same object or share a canonical text. */
export const sameLink = (
  a: Link | null | undefined,
  b: Link | null | undefined
): boolean => {
  if (a === b) {
    return true;
  }
  if (a === null || a === undefined || b === null || b === undefined) {
    return false;
  }
  const text = locationText(a);
  return text !== null && text === locationText(b);
};

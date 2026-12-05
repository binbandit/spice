import type { StandardSchemaV1 } from "@standard-schema/spec";

import { SCHEMA_VENDOR } from "@/brand";

export type IssuePath = readonly (string | number)[];

export type CheckResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly path: IssuePath;
      readonly expected: string;
      readonly received: string;
    };

type Rejection = Extract<CheckResult<never>, { readonly ok: false }>;

/** An rpc field validator: a Standard Schema (vendor `spice`) plus a path-aware `check` the server composes. */
export interface Validator<T> extends StandardSchemaV1<unknown, T> {
  /** What it accepts, as issue text: `string`, `"list" | "board"`, `record of number`. */
  readonly expects: string;
  readonly check: (value: unknown, path: IssuePath) => CheckResult<T>;
}

/**
 * A field an object may omit: `rpcObject` leaves it out of the value when missing or `undefined`, so the value
 * type is `T` behind an optional key. On its own it also lets `undefined` through.
 */
export interface OptionalValidator<T> extends Validator<T> {
  readonly optional: true;
}

export type Fields = Readonly<Record<string, Validator<unknown>>>;

/** The keys of `F` whose validator is optional. */
export type OptionalKeys<F extends Fields> = {
  readonly [K in keyof F]: F[K] extends OptionalValidator<unknown> ? K : never;
}[keyof F];

/** The object a set of fields validates to: optional validators make optional keys. */
export type FieldsValue<F extends Fields> = {
  readonly [
    K in Exclude<keyof F, OptionalKeys<F>>
  ]: StandardSchemaV1.InferOutput<F[K]>;
} & {
  readonly [K in OptionalKeys<F>]?: StandardSchemaV1.InferOutput<F[K]>;
};

export interface ObjectValidator<F extends Fields> extends Validator<
  FieldsValue<F>
> {
  readonly fields: Readonly<F>;
}

const describe = (value: unknown): string => {
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  if (value instanceof Uint8Array) {
    return "Uint8Array";
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    return "non-finite number";
  }
  return typeof value;
};

const pass = <T>(value: T): CheckResult<T> => ({ ok: true, value });

const reject = (
  path: IssuePath,
  expected: string,
  value: unknown
): Rejection => ({
  expected,
  ok: false,
  path,
  received: describe(value),
});

const toResult = <T>(result: CheckResult<T>): StandardSchemaV1.Result<T> =>
  result.ok
    ? { value: result.value }
    : {
        issues: [
          {
            message: `must be ${result.expected}, got ${result.received}`,
            path: result.path,
          },
        ],
      };

const validator = <T>(
  expects: string,
  check: (value: unknown, path: IssuePath) => CheckResult<T>
): Validator<T> =>
  Object.freeze({
    "~standard": Object.freeze({
      validate: (value: unknown) => toResult(check(value, [])),
      vendor: SCHEMA_VENDOR,
      version: 1 as const,
    }),
    check,
    expects,
  });

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isOptional = (field: Validator<unknown>): boolean =>
  "optional" in field && field.optional === true;

/** A failure reported for `path` itself keeps `expected`; deeper failures keep their own detail. */
const atLevel = (
  path: IssuePath,
  failure: Rejection,
  expected: string
): Rejection =>
  failure.path.length > path.length ? failure : { ...failure, expected };

export const rpcString = (): Validator<string> =>
  validator("string", (value, path) =>
    typeof value === "string" ? pass(value) : reject(path, "string", value)
  );

/** Finite numbers only: NaN and infinities do not survive JSON and are rejected. */
export const rpcNumber = (): Validator<number> =>
  validator("number", (value, path) =>
    typeof value === "number" && Number.isFinite(value)
      ? pass(value)
      : reject(path, "number", value)
  );

export const rpcBoolean = (): Validator<boolean> =>
  validator("boolean", (value, path) =>
    typeof value === "boolean" ? pass(value) : reject(path, "boolean", value)
  );

export const rpcBytes = (): Validator<Uint8Array> =>
  validator("Uint8Array", (value, path) =>
    value instanceof Uint8Array
      ? pass(value)
      : reject(path, "Uint8Array", value)
  );

export const rpcUnknown = (): Validator<unknown> =>
  validator("unknown", (value) => pass(value));

export const rpcLiteral = <const L extends string | number | boolean | null>(
  literal: L
): Validator<L> => {
  const expects = JSON.stringify(literal);
  return validator(expects, (value, path) =>
    value === literal ? pass(literal) : reject(path, expects, value)
  );
};

export function rpcOptional<T>(member: Validator<T>): OptionalValidator<T>;
export function rpcOptional(
  member: Validator<unknown>
): OptionalValidator<unknown> {
  return {
    ...validator(member.expects, (value, path) =>
      value === undefined ? pass(undefined) : member.check(value, path)
    ),
    optional: true,
  };
}

export const rpcNullable = <T>(member: Validator<T>): Validator<T | null> => {
  const expects = `${member.expects} | null`;
  return validator<T | null>(expects, (value, path) => {
    if (value === null) {
      return pass(null);
    }
    const checked = member.check(value, path);
    return checked.ok ? checked : atLevel(path, checked, expects);
  });
};

export const rpcUnion = <const Members extends readonly Validator<unknown>[]>(
  ...members: Members
): Validator<StandardSchemaV1.InferOutput<Members[number]>> => {
  const expects = members.map((member) => member.expects).join(" | ");
  return validator(expects, (value, path) => {
    for (const member of members) {
      const checked = member.check(value, path);
      if (checked.ok) {
        return pass(checked.value);
      }
    }
    return reject(path, expects, value);
  });
};

export const rpcArray = <T>(member: Validator<T>): Validator<T[]> => {
  const expects = `${member.expects}[]`;
  return validator(expects, (value, path) => {
    if (!Array.isArray(value)) {
      return reject(path, expects, value);
    }
    const items: T[] = [];
    for (const [index, item] of value.entries()) {
      const checked = member.check(item, [...path, index]);
      if (!checked.ok) {
        return checked;
      }
      items.push(checked.value);
    }
    return pass(items);
  });
};

/** A string-keyed record; a bad entry is reported as the record's shape. */
export const rpcRecord = <T>(
  member: Validator<T>
): Validator<Record<string, T>> => {
  const expects = `record of ${member.expects}`;
  return validator(expects, (value, path) => {
    if (!isRecord(value)) {
      return reject(path, expects, value);
    }
    const entries: [string, T][] = [];
    for (const [key, item] of Object.entries(value)) {
      const checked = member.check(item, [...path, key]);
      if (!checked.ok) {
        return checked.path.length > path.length + 1
          ? checked
          : { ...checked, expected: expects, path };
      }
      entries.push([key, checked.value]);
    }
    return pass(Object.fromEntries(entries));
  });
};

/** Checks the declared fields and drops every other one, so handlers only ever see declared data. */
export function rpcObject<const F extends Fields>(
  fields: F
): ObjectValidator<F>;
export function rpcObject(fields: Fields): ObjectValidator<Fields> {
  const declared = Object.entries(fields);
  return {
    ...validator("object", (value, path) => {
      if (!isRecord(value)) {
        return reject(path, "object", value);
      }
      const entries: [string, unknown][] = [];
      for (const [key, field] of declared) {
        const raw = Object.hasOwn(value, key) ? value[key] : undefined;
        if (raw === undefined && isOptional(field)) {
          continue;
        }
        const checked = field.check(raw, [...path, key]);
        if (!checked.ok) {
          return checked;
        }
        entries.push([key, checked.value]);
      }
      return pass(Object.fromEntries(entries));
    }),
    fields: Object.freeze({ ...fields }),
  };
}

/** True for validators built here (the only ones `rpcMethod().args({...})` accepts as fields). */
export const isRpcValidator = (value: unknown): value is Validator<unknown> =>
  typeof value === "object" &&
  value !== null &&
  "~standard" in value &&
  "check" in value &&
  typeof value.check === "function" &&
  "expects" in value &&
  typeof value.expects === "string";

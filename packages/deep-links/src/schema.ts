import type { StandardSchemaV1 } from "@standard-schema/spec";

import { SCHEMA_VENDOR } from "@/brand";
import { hasControlCharacters, hasLoneSurrogates } from "@/characters";
import { DeepLinkDeclarationError } from "@/errors";

export type IssuePath = readonly (string | number)[];

export type ParamCheck =
  | { readonly ok: true; readonly value: string }
  | {
      readonly ok: false;
      readonly path: IssuePath;
      readonly expected: string;
      readonly received: string;
    };

/**
 * A query parameter of a route: a Standard Schema over strings with a path-aware `check` (the same shape as the
 * `@usespice/rpc` validators, so either can declare a route).
 */
export interface RouteParam extends StandardSchemaV1<unknown, string> {
  readonly expects: string;
  readonly check: (value: unknown, path: IssuePath) => ParamCheck;
  /** Tab, LF and CR are allowed in the decoded value. */
  readonly lineBreaks?: true;
  readonly optional?: true;
}

export interface OptionalRouteParam extends RouteParam {
  readonly optional: true;
}

export interface RouteStringOptions {
  /** Matched against the whole decoded value. */
  readonly pattern?: RegExp;
  /** The only values allowed. */
  readonly oneOf?: readonly string[];
  readonly maxDecodedLength?: number;
  readonly lineBreaks?: boolean;
}

const routeParam = (
  expects: string,
  accepts: (value: string) => boolean
): RouteParam => {
  const check = (value: unknown, path: IssuePath): ParamCheck =>
    typeof value === "string" && accepts(value)
      ? { ok: true, value }
      : { expected: expects, ok: false, path, received: typeof value };
  return Object.freeze({
    "~standard": Object.freeze({
      validate: (value: unknown): StandardSchemaV1.Result<string> => {
        const checked = check(value, []);
        return checked.ok
          ? { value: checked.value }
          : {
              issues: [
                {
                  message: `must be ${checked.expected}, got ${checked.received}`,
                  path: checked.path,
                },
              ],
            };
      },
      vendor: SCHEMA_VENDOR,
      version: 1 as const,
    }),
    check,
    expects,
  });
};

const checkOneOf = (oneOf: readonly string[]): void => {
  if (oneOf.length === 0) {
    throw new DeepLinkDeclarationError(
      "routeString oneOf must name at least one value"
    );
  }
  if (new Set(oneOf).size !== oneOf.length) {
    throw new DeepLinkDeclarationError(
      "routeString oneOf values must be distinct"
    );
  }
  for (const value of oneOf) {
    if (
      value.length === 0 ||
      hasControlCharacters(value) ||
      hasLoneSurrogates(value)
    ) {
      throw new DeepLinkDeclarationError(
        "routeString oneOf values must be nonempty, control-character free, and well-formed UTF-16"
      );
    }
  }
};

const checkOptions = (options: RouteStringOptions): void => {
  if (options.pattern !== undefined && options.oneOf !== undefined) {
    throw new DeepLinkDeclarationError(
      "routeString takes a pattern or a oneOf list, not both"
    );
  }
  if (options.lineBreaks === true && options.oneOf !== undefined) {
    throw new DeepLinkDeclarationError(
      "routeString takes lineBreaks or a oneOf list, not both"
    );
  }
  const { maxDecodedLength } = options;
  if (
    maxDecodedLength !== undefined &&
    !(Number.isSafeInteger(maxDecodedLength) && maxDecodedLength >= 1)
  ) {
    throw new DeepLinkDeclarationError(
      "routeString maxDecodedLength must be a positive integer"
    );
  }
  if (options.oneOf !== undefined) {
    checkOneOf(options.oneOf);
  }
};

// Patterns match the whole value; g/m/y would make matching stateful or line-based.
const anchored = (pattern: RegExp): RegExp =>
  new RegExp(
    `^(?:${pattern.source})$`,
    pattern.flags.replaceAll(/[gmy]/gu, "")
  );

const describe = (
  options: RouteStringOptions,
  matcher: RegExp | undefined
): string => {
  let base = "string";
  if (options.oneOf !== undefined) {
    base = options.oneOf.map((value) => JSON.stringify(value)).join(" | ");
  } else if (matcher !== undefined && options.pattern !== undefined) {
    base = `string matching /${options.pattern.source}/${matcher.flags}`;
  }
  return options.maxDecodedLength === undefined
    ? base
    : `${base} of at most ${options.maxDecodedLength} characters`;
};

/** A string parameter, optionally limited to a pattern, a list of values or a decoded length. */
export const routeString = (
  input?: RegExp | RouteStringOptions
): RouteParam => {
  const options: RouteStringOptions =
    input instanceof RegExp ? { pattern: input } : (input ?? {});
  checkOptions(options);
  const matcher =
    options.pattern === undefined ? undefined : anchored(options.pattern);
  const allowed =
    options.oneOf === undefined ? undefined : new Set(options.oneOf);
  const { maxDecodedLength } = options;
  const param = routeParam(
    describe(options, matcher),
    (value) =>
      (maxDecodedLength === undefined || value.length <= maxDecodedLength) &&
      (allowed === undefined || allowed.has(value)) &&
      (matcher === undefined || matcher.test(value))
  );
  return options.lineBreaks === true
    ? Object.freeze({ ...param, lineBreaks: true })
    : param;
};

/** A parameter a link may leave out. */
export const routeOptional = <P extends RouteParam>(
  param: P
): P & { readonly optional: true } => ({
  ...param,
  optional: true as const,
});

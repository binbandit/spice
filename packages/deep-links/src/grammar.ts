import { DeepLinkBuildError } from "@/build-error";
import {
  hasControlCharacters,
  hasLoneSurrogates,
  isPrintableAscii,
} from "@/characters";
import type { RouteParam } from "@/schema";
import type { DeepLinkRejection, RouteDeclaration } from "@/types";

export interface Route {
  readonly name: string;
  readonly declaration: RouteDeclaration;
}

export interface Grammar {
  readonly authority: string;
  readonly canonicalScheme: string;
  readonly schemePrefixes: readonly string[];
  readonly maxUrlLength: number;
  readonly routesByName: ReadonlyMap<string, Route>;
  readonly routesByPath: ReadonlyMap<string, Route>;
}

export type ErasedLink = Readonly<Record<string, string | number>>;

export type ErasedParse =
  | {
      readonly ok: true;
      readonly parsed: {
        readonly link: ErasedLink;
        readonly canonicalUrl: string;
      };
    }
  | { readonly ok: false; readonly reason: DeepLinkRejection };

const MALFORMED_PERCENT = /%(?![0-9A-Fa-f]{2})/u;
const DOT_SEGMENT = /\/\.{1,2}(?:\/|$)/u;

type Verdict =
  | "ok"
  | "not-a-string"
  | "empty"
  | "control"
  | "lone-surrogate"
  | "invalid";

const classify = (param: RouteParam, value: unknown): Verdict => {
  if (typeof value !== "string") {
    return "not-a-string";
  }
  if (value.length === 0) {
    return "empty";
  }
  if (hasControlCharacters(value, param.lineBreaks === true)) {
    return "control";
  }
  if (hasLoneSurrogates(value)) {
    return "lone-surrogate";
  }
  return param.check(value, []).ok ? "ok" : "invalid";
};

const rejected = (reason: DeepLinkRejection): ErasedParse => ({
  ok: false,
  reason,
});

const canonicalUrl = (
  grammar: Grammar,
  route: Route,
  entries: readonly (readonly [string, string])[]
): string => {
  const base = `${grammar.canonicalScheme}://${grammar.authority}${route.declaration.path}`;
  return entries.length === 0
    ? base
    : `${base}?${entries.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&")}`;
};

/** Checks that need no URL parser: shape, encoding and traversal tricks are refused before `new URL` sees them. */
const precheck = (grammar: Grammar, raw: unknown): DeepLinkRejection | null => {
  if (typeof raw !== "string") {
    return "not-a-string";
  }
  if (raw.length === 0) {
    return "empty";
  }
  if (raw.length > grammar.maxUrlLength) {
    return "over-length";
  }
  if (!isPrintableAscii(raw)) {
    return "non-printable";
  }
  if (raw.includes("#")) {
    return "fragment";
  }
  if (raw.includes("\\")) {
    return "backslash";
  }
  if (MALFORMED_PERCENT.test(raw)) {
    return "percent-encoding";
  }
  const queryStart = raw.indexOf("?");
  const beforeQuery = queryStart === -1 ? raw : raw.slice(0, queryStart);
  if (beforeQuery.includes("%")) {
    return "path-encoding";
  }
  if (DOT_SEGMENT.test(beforeQuery)) {
    return "dot-segment";
  }
  const lower = raw.toLowerCase();
  return grammar.schemePrefixes.some((prefix) => lower.startsWith(prefix))
    ? null
    : "scheme";
};

const locate = (grammar: Grammar, raw: string): Route | DeepLinkRejection => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "unparseable";
  }
  if (url.username !== "" || url.password !== "") {
    return "userinfo";
  }
  if (url.port !== "") {
    return "port";
  }
  if (url.host !== grammar.authority) {
    return "authority";
  }
  return grammar.routesByPath.get(url.pathname) ?? "path";
};

const readQuery = (
  route: Route,
  raw: string
): Map<string, string> | DeepLinkRejection => {
  const { params } = route.declaration;
  const seen = new Map<string, string>();
  for (const [key, value] of new URL(raw).searchParams) {
    const param = Object.hasOwn(params, key) ? params[key] : undefined;
    if (param === undefined) {
      return "query-key";
    }
    if (seen.has(key)) {
      return "query-duplicate";
    }
    const verdict = classify(param, value);
    if (verdict === "empty" || verdict === "control") {
      return "query-value";
    }
    if (verdict !== "ok") {
      return "param-invalid";
    }
    seen.set(key, value);
  }
  return seen;
};

export const parseDeepLink = (grammar: Grammar, raw: unknown): ErasedParse => {
  const refused = precheck(grammar, raw);
  if (refused !== null || typeof raw !== "string") {
    return rejected(refused ?? "not-a-string");
  }
  const route = locate(grammar, raw);
  if (typeof route === "string") {
    return rejected(route);
  }
  const seen = readQuery(route, raw);
  if (typeof seen === "string") {
    return rejected(seen);
  }
  const entries: [string, string][] = [];
  for (const [key, param] of Object.entries(route.declaration.params)) {
    const value = seen.get(key);
    if (value === undefined) {
      if (param.optional === true) {
        continue;
      }
      return rejected("query-missing");
    }
    entries.push([key, value]);
  }
  const url = canonicalUrl(grammar, route, entries);
  if (url.length > grammar.maxUrlLength) {
    return rejected("over-length");
  }
  const link: ErasedLink = Object.freeze({
    ...Object.fromEntries(entries),
    route: route.name,
    version: route.declaration.version,
  });
  return { ok: true, parsed: { canonicalUrl: url, link } };
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** True for a value that `parse` could have produced: a declared route, its version and valid parameters. */
export const isDeepLinkValue = (grammar: Grammar, value: unknown): boolean => {
  if (!isRecord(value)) {
    return false;
  }
  const own = (key: string): unknown =>
    Object.hasOwn(value, key) ? value[key] : undefined;
  const name = own("route");
  const route =
    typeof name === "string" ? grammar.routesByName.get(name) : undefined;
  if (route === undefined || own("version") !== route.declaration.version) {
    return false;
  }
  const { params } = route.declaration;
  if (
    Object.keys(value).some(
      (key) =>
        key !== "version" && key !== "route" && !Object.hasOwn(params, key)
    )
  ) {
    return false;
  }
  return Object.entries(params).every(([key, param]) => {
    const raw = own(key);
    return raw === undefined
      ? param.optional === true
      : classify(param, raw) === "ok";
  });
};

export const buildDeepLinkUrl = (
  grammar: Grammar,
  routeName: string,
  supplied: Readonly<Record<string, string | undefined>> = {}
): string => {
  const route = grammar.routesByName.get(routeName);
  if (route === undefined) {
    throw new DeepLinkBuildError(`route "${routeName}" is not declared`);
  }
  const { params } = route.declaration;
  for (const key of Object.keys(supplied)) {
    if (!Object.hasOwn(params, key)) {
      throw new DeepLinkBuildError(
        `route "${routeName}" has no param "${key}"`
      );
    }
  }
  const entries: [string, string][] = [];
  for (const [key, param] of Object.entries(params)) {
    const value = Object.hasOwn(supplied, key) ? supplied[key] : undefined;
    if (value === undefined) {
      if (param.optional === true) {
        continue;
      }
      throw new DeepLinkBuildError(
        `route "${routeName}" requires param "${key}"`
      );
    }
    if (classify(param, value) !== "ok") {
      throw new DeepLinkBuildError(
        `route "${routeName}" param "${key}" must be ${param.expects}`
      );
    }
    entries.push([key, value]);
  }
  const url = canonicalUrl(grammar, route, entries);
  if (url.length > grammar.maxUrlLength) {
    throw new DeepLinkBuildError(
      `route "${routeName}" builds a URL longer than ${grammar.maxUrlLength} characters`
    );
  }
  return url;
};

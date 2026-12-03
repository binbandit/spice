import type { OptionalRouteParam, RouteParam } from "@/schema";

export type RouteParams = Readonly<Record<string, RouteParam>>;

export interface RouteDeclaration<Params extends RouteParams = RouteParams> {
  readonly path: string;
  readonly version: number;
  readonly params: Params;
}

export type Routes = Readonly<Record<string, RouteDeclaration>>;

type Simplify<T> = { [K in keyof T]: T[K] };

export type ParamValues<Params extends RouteParams> = Simplify<
  {
    readonly [
      K in keyof Params as Params[K] extends OptionalRouteParam ? never : K
    ]: string;
  } & {
    readonly [
      K in keyof Params as Params[K] extends OptionalRouteParam ? K : never
    ]?: string;
  }
>;

/** A parsed link: the route name and version, plus its decoded parameters. */
export type DeepLink<R extends Routes> = {
  [Name in keyof R & string]: Simplify<
    { readonly version: number; readonly route: Name } & ParamValues<
      R[Name]["params"]
    >
  >;
}[keyof R & string];

export interface ParsedDeepLink<R extends Routes> {
  readonly link: DeepLink<R>;
  /** One URL per link: the canonical scheme, parameters in declaration order, percent-encoded. */
  readonly canonicalUrl: string;
}

/** Why `parse` refused a URL, in the order the checks run. */
export type DeepLinkRejection =
  | "not-a-string"
  | "empty"
  | "over-length"
  | "non-printable"
  | "fragment"
  | "backslash"
  | "percent-encoding"
  | "path-encoding"
  | "dot-segment"
  | "scheme"
  | "unparseable"
  | "userinfo"
  | "port"
  | "authority"
  | "path"
  | "query-key"
  | "query-duplicate"
  | "query-value"
  | "param-invalid"
  | "query-missing";

export type ParseResult<R extends Routes> =
  | { readonly ok: true; readonly parsed: ParsedDeepLink<R> }
  | { readonly ok: false; readonly reason: DeepLinkRejection };

type BuildArgs<Params extends RouteParams> =
  Record<never, never> extends ParamValues<Params>
    ? [params?: ParamValues<Params>]
    : [params: ParamValues<Params>];

export interface DeepLinkSurface<R extends Routes> {
  readonly authority: string;
  readonly schemes: readonly string[];
  readonly maxUrlLength: number;
  readonly routes: R;
  /** Total and deterministic: any input gives a parsed link or a reason. */
  readonly parse: (raw: unknown) => ParseResult<R>;
  readonly buildUrl: <Name extends keyof R & string>(
    route: Name,
    ...params: BuildArgs<R[Name]["params"]>
  ) => string;
  /** The URL that opens an app location, through the surface's `locationRoute()`. */
  readonly buildLocationUrl: (location: string) => string;
  readonly isDeepLink: (value: unknown) => value is DeepLink<R>;
}

export interface DeepLinkSurfaceOptions<R extends Routes> {
  /** The URL host: a lowercase token. */
  readonly authority: string;
  /** Accepted schemes; the first is canonical. Web schemes (http, file, ...) are refused. */
  readonly schemes: readonly string[];
  readonly maxUrlLength: number;
  readonly routes: R;
}

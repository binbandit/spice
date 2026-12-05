// Deep-link contract (spec 4.7.1 `@usespice/deep-links`, behavior in research/01b-dune-navigation.md 2.13).
import type { Clock, Validator } from "@/impl/types";

export interface RouteStringOptions {
  readonly pattern?: RegExp;
  readonly oneOf?: readonly string[];
  readonly maxDecodedLength?: number;
  readonly lineBreaks?: boolean;
}
/** A route param validator: an rpc-style validator over decoded strings. */
export interface RouteParam extends Validator<string> {
  readonly optional?: true;
  readonly lineBreaks?: true;
}
export interface RouteDeclaration {
  readonly path: string;
  readonly version: number;
  readonly params: Readonly<Record<string, RouteParam>>;
}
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
/** A parsed link: `{ version, route, ...params }`. */
export type DeepLinkValue = Readonly<Record<string, string | number>> & {
  readonly version: number;
  readonly route: string;
};
export interface ParsedDeepLink {
  readonly link: DeepLinkValue;
  readonly canonicalUrl: string;
}
export type DeepLinkParse =
  | { readonly ok: true; readonly parsed: ParsedDeepLink }
  | { readonly ok: false; readonly reason: DeepLinkRejection };
export interface DeepLinkSurfaceOptions {
  readonly authority: string;
  readonly schemes: readonly string[];
  readonly maxUrlLength: number;
  readonly routes: Readonly<Record<string, RouteDeclaration>>;
}
export interface DeepLinkSurface {
  readonly authority: string;
  readonly schemes: readonly string[];
  readonly maxUrlLength: number;
  readonly parse: (raw: unknown) => DeepLinkParse;
  readonly buildUrl: (
    route: string,
    params?: Readonly<Record<string, string>>
  ) => string;
  readonly buildLocationUrl: (location: string) => string;
  readonly isDeepLink: (value: unknown) => boolean;
}
export type DropReason = "duplicate" | "queue-full" | "rate-limited";
export interface IntakeHandlers {
  readonly dispatch: (parsed: ParsedDeepLink) => void;
  readonly focus: () => void;
  readonly onRejected: (reason: DeepLinkRejection, source: unknown) => void;
  readonly onDropped: (reason: DropReason, source: unknown) => void;
  readonly clock?: Clock;
}
export interface DeepLinkIntake {
  readonly handleCandidate: (raw: string, source: unknown) => boolean;
  readonly handleArgv: (argv: readonly string[], source: unknown) => boolean;
  readonly markRendererReady: () => void;
  readonly markRendererNotReady: () => void;
  readonly hasPendingActivation: () => boolean;
}

export interface DeepLinksApi {
  readonly routeString: (options?: RegExp | RouteStringOptions) => RouteParam;
  readonly routeOptional: (param: RouteParam) => RouteParam;
  readonly deepLinkRoute: (
    path: string,
    params: Readonly<Record<string, RouteParam>>
  ) => RouteDeclaration;
  readonly declareDeepLinkSurface: (
    options: DeepLinkSurfaceOptions
  ) => DeepLinkSurface;
  readonly createDeepLinkIntake: (
    surface: DeepLinkSurface,
    handlers: IntakeHandlers
  ) => DeepLinkIntake;
  readonly DeepLinkDeclarationError: abstract new (...args: never[]) => Error;
  readonly DeepLinkBuildError: abstract new (...args: never[]) => Error;
}

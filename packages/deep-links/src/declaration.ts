import { DeepLinkBuildError } from "@/build-error";
import { DeepLinkDeclarationError } from "@/errors";
import { buildDeepLinkUrl, isDeepLinkValue, parseDeepLink } from "@/grammar";
import type { ErasedLink, ErasedParse, Grammar, Route } from "@/grammar";
import { routeString } from "@/schema";
import type { RouteParam } from "@/schema";
import type {
  DeepLinkSurface,
  DeepLinkSurfaceOptions,
  RouteDeclaration,
  RouteParams,
  Routes,
} from "@/types";

const ROUTE_PATH = /^\/v(?<version>0|[1-9]\d*)(?:\/[a-z0-9-]+)+$/u;
const PARAM_NAME = /^[a-z][a-zA-Z0-9]*$/u;
const RESERVED_PARAM_NAMES = new Set(["version", "route", "source"]);
const TOKEN = /^[a-z][a-z0-9-]*$/u;
const SCHEME = /^[a-z][a-z0-9+.-]*$/u;
const WEB_SCHEMES = new Set(["file", "ftp", "http", "https", "ws", "wss"]);
const LOCATION_MAX_LENGTH = 4096;

// Only routes built here are accepted by a surface; the location route is remembered so the surface can find it.
const builtRoutes = new WeakMap<RouteDeclaration, "route" | "location">();

const isRouteParam = (value: unknown): value is RouteParam =>
  typeof value === "object" &&
  value !== null &&
  "check" in value &&
  typeof value.check === "function" &&
  "expects" in value &&
  typeof value.expects === "string";

const buildRoute = <const Params extends RouteParams>(
  path: string,
  params: Params,
  kind: "route" | "location"
): RouteDeclaration<Params> => {
  const version = ROUTE_PATH.exec(path)?.groups?.version;
  if (version === undefined) {
    throw new DeepLinkDeclarationError(
      `route path "${path}" must be /v<version>/<segment> with lowercase kebab segments`
    );
  }
  for (const [name, param] of Object.entries(params)) {
    if (!PARAM_NAME.test(name) || RESERVED_PARAM_NAMES.has(name)) {
      throw new DeepLinkDeclarationError(
        `route path "${path}" has an invalid param name "${name}"`
      );
    }
    if (!isRouteParam(param)) {
      throw new DeepLinkDeclarationError(
        `route path "${path}" param "${name}" is not a validator`
      );
    }
  }
  const route = Object.freeze({
    params: Object.freeze({ ...params }),
    path,
    version: Number(version),
  });
  builtRoutes.set(route, kind);
  return route;
};

/** A versioned route (`/v1/open`) and its query parameters, in canonical order. */
export const deepLinkRoute = <const Params extends RouteParams>(
  path: string,
  params: Params
): RouteDeclaration<Params> => buildRoute(path, params, "route");

/** The route `buildLocationUrl` uses: one `location` parameter carrying an app location text. */
export const locationRoute = (
  path = "/v1/location",
  options: { readonly maxDecodedLength?: number } = {}
): RouteDeclaration<{ readonly location: RouteParam }> =>
  buildRoute(
    path,
    {
      location: routeString({
        maxDecodedLength: options.maxDecodedLength ?? LOCATION_MAX_LENGTH,
      }),
    },
    "location"
  );

const checkSchemes = (schemes: readonly string[]): string => {
  const [canonical] = schemes;
  if (canonical === undefined) {
    throw new DeepLinkDeclarationError("schemes must name at least one scheme");
  }
  if (new Set(schemes).size !== schemes.length) {
    throw new DeepLinkDeclarationError("schemes must be distinct");
  }
  for (const scheme of schemes) {
    if (!SCHEME.test(scheme)) {
      throw new DeepLinkDeclarationError(
        `scheme "${scheme}" must be a lowercase URI scheme token`
      );
    }
    if (WEB_SCHEMES.has(scheme)) {
      throw new DeepLinkDeclarationError(
        `scheme "${scheme}" is a reserved web scheme`
      );
    }
  }
  return canonical;
};

const indexRoutes = (routes: Routes) => {
  const byName = new Map<string, Route>();
  const byPath = new Map<string, Route>();
  let location: string | null = null;
  for (const [name, declaration] of Object.entries(routes)) {
    if (!TOKEN.test(name)) {
      throw new DeepLinkDeclarationError(
        `route name "${name}" must be a lowercase kebab token`
      );
    }
    const kind = builtRoutes.get(declaration);
    if (kind === undefined) {
      throw new DeepLinkDeclarationError(
        `route "${name}" must come from deepLinkRoute(...)`
      );
    }
    if (byPath.has(declaration.path)) {
      throw new DeepLinkDeclarationError(
        `route path "${declaration.path}" is declared twice`
      );
    }
    const route = { declaration, name };
    byName.set(name, route);
    byPath.set(declaration.path, route);
    if (kind === "location") {
      location ??= name;
    }
  }
  return { byName, byPath, location };
};

interface ErasedSurface {
  readonly authority: string;
  readonly schemes: readonly string[];
  readonly maxUrlLength: number;
  readonly routes: Routes;
  readonly parse: (raw: unknown) => ErasedParse;
  // Typed loosely here; the public overload types each route's params.
  readonly buildUrl: (route: string, ...params: never[]) => string;
  readonly buildLocationUrl: (location: string) => string;
  readonly isDeepLink: (value: unknown) => value is ErasedLink;
}

/**
 * A strict deep-link grammar, `scheme://authority/v<N>/<path>?key=value`, for links that cross a trust boundary:
 * parsing is total and deterministic, and every parsed link has exactly one canonical URL.
 */
export function declareDeepLinkSurface<const R extends Routes>(
  options: DeepLinkSurfaceOptions<R>
): DeepLinkSurface<R>;
export function declareDeepLinkSurface(
  options: DeepLinkSurfaceOptions<Routes>
): ErasedSurface {
  if (!TOKEN.test(options.authority)) {
    throw new DeepLinkDeclarationError(
      `authority "${options.authority}" must be a lowercase token`
    );
  }
  const canonicalScheme = checkSchemes(options.schemes);
  const { maxUrlLength } = options;
  if (!(Number.isSafeInteger(maxUrlLength) && maxUrlLength >= 1)) {
    throw new DeepLinkDeclarationError(
      "maxUrlLength must be a positive integer"
    );
  }
  const routes = indexRoutes(options.routes);
  const grammar: Grammar = {
    authority: options.authority,
    canonicalScheme,
    maxUrlLength,
    routesByName: routes.byName,
    routesByPath: routes.byPath,
    schemePrefixes: options.schemes.map((scheme) => `${scheme}:`),
  };
  return Object.freeze({
    authority: options.authority,
    buildLocationUrl: (location: string) => {
      if (routes.location === null) {
        throw new DeepLinkBuildError("the surface declares no locationRoute()");
      }
      return buildDeepLinkUrl(grammar, routes.location, { location });
    },
    buildUrl: (
      route: string,
      params?: Readonly<Record<string, string | undefined>>
    ) => buildDeepLinkUrl(grammar, route, params),
    isDeepLink: (value: unknown): value is ErasedLink =>
      isDeepLinkValue(grammar, value),
    maxUrlLength,
    parse: (raw: unknown) => parseDeepLink(grammar, raw),
    routes: Object.freeze({ ...options.routes }),
    schemes: Object.freeze([...options.schemes]),
  });
}

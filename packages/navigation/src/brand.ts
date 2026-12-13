// Every brand string this package writes derives from `BRAND`, so renaming the library is a one-line change.
export const BRAND = "spice";

/** View-transition types read `<brand>:open`, `<brand>:back`, `<brand>:workspace-only`... */
export const VIEW_TRANSITION_PREFIX = BRAND;

/** The attribute naming the slot a DOM subtree renders: `data-<brand>-surface`. */
export const SURFACE_ATTRIBUTE = `data-${BRAND}-surface`;

/** The `<Activity>` name of the workspace home. */
export const HOME_ACTIVITY = `${BRAND}:home`;

/** Validation messages name the framework. */
export const PRODUCT = "Spice";

/** The app config file `spiceDefines` and the Vite plugin read: `<brand>.config.mjs`. */
export const CONFIG_FILE = `${BRAND}.config.mjs`;

/** The build-time defines an app is stamped with: its id, and whether it sends telemetry. */
export const APP_ID_DEFINE = `__${BRAND.toUpperCase()}_APP_ID__`;
export const TELEMETRY_DEFINE = `__${BRAND.toUpperCase()}_TELEMETRY__`;

// A bundler replaces these identifiers where they are written, so they are spelled out here, once; they must
// stay equal to APP_ID_DEFINE and TELEMETRY_DEFINE.
declare const __SPICE_APP_ID__: unknown;
declare const __SPICE_TELEMETRY__: unknown;

// `typeof` is the one read of an undeclared identifier that does not throw, so an unstamped build reads undefined.

/** The stamped app id, or undefined in a build that was not stamped. */
export const stampedAppId = (): string | undefined =>
  typeof __SPICE_APP_ID__ === "string" ? __SPICE_APP_ID__ : undefined;

/** The stamped telemetry flag, or undefined in a build that was not stamped. */
export const stampedTelemetry = (): boolean | undefined =>
  typeof __SPICE_TELEMETRY__ === "boolean" ? __SPICE_TELEMETRY__ : undefined;

/** The `Symbol.for` key of `RENDER_TRACE_SESSION`, for a host script that does not import Spice. */
export const RENDER_TRACE_SESSION_KEY = `${BRAND}.render-trace.session`;

/** What a host puts on `globalThis`, before the app loads, to have it trace renders (a `RenderTraceSession`). */
export const RENDER_TRACE_SESSION = Symbol.for(RENDER_TRACE_SESSION_KEY);

/** The instrumentation scope of render spans, and their attributes' prefix: `<brand>.entrypoint`, ... */
export const TRACE_ATTRIBUTE_PREFIX = BRAND;

/** What `portSink` posts: `{ type: RENDER_TRACE_MESSAGE, events }`. */
export const RENDER_TRACE_MESSAGE = `${BRAND}.render-trace`;

/** The performance-timeline measure an over-budget render or loading wait gets, followed by its budget id. */
export const OVER_BUDGET_MEASURE = `${BRAND}.over-budget:`;

export const RENDER_TRACE_HOOK_STUB_KEY = `${BRAND}.render-trace.hook-stub`;
export const RENDER_TRACE_HOOK_STUB = Symbol.for(RENDER_TRACE_HOOK_STUB_KEY);

export const PRELOAD_MANIFEST = `${BRAND}.preload.json`;

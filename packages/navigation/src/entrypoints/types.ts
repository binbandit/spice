import type { StandardSchemaV1 } from "@standard-schema/spec";

import type { Availability, AvailabilityPolicy } from "@/availability";
import type { Link } from "@/links/link";
import type { External, Handled, Redirect } from "@/links/outcomes";

export type PreloadCause = "open" | "restore" | "prepare" | "intent";

export interface NavContext<Deps> {
  readonly signal: AbortSignal;
  readonly deps: Deps;
  readonly cause: PreloadCause;
}

/** Where an open should land: `here` (the default) or `side`; apps may add their own. */
export type Disposition = string;

export interface TilesetRouteConfig {
  /** Params a new route link copies from the link that seeded it. */
  readonly inherit?: readonly string[];
  /** Whether tab focus changes create history entries. */
  readonly history?: "location" | "tab" | { readonly tab: "shown" };
  /** Which tab becomes active after one closes. */
  readonly close?: "neighbour" | "recent" | "row-recent";
  readonly maxRows?: number;
  /** A row with fewer panes closes the route. */
  readonly minPanes?: number;
  /** One row per follow key. */
  readonly rows?: "per-key";
  readonly reopen?: {
    readonly max: number;
    readonly existing?: "skip" | "activate";
  };
  /** Opening a tab that exists elsewhere focuses it. */
  readonly reveal?: "existing" | "none";
  /** Whether opens join the focused tileset. */
  readonly join?: "focused" | "never";
}

export type ResolveOutcome = Redirect | External | Handled | undefined;

export interface EntrypointOptions<P, Value, Deps, Facts> {
  readonly id?: string;
  readonly index?: true;
  readonly params?: StandardSchemaV1<unknown, P>;
  readonly tileset?:
    | boolean
    | "route"
    | ({ readonly role: "route" } & TilesetRouteConfig);
  readonly viewBoundary?: string;
  readonly availability?: AvailabilityPolicy<Facts>;
  readonly preload?: (
    link: Link<P>,
    context: NavContext<Deps>
  ) => void | Promise<void>;
  /** May also throw `redirect(...)`. */
  readonly loader?: (
    link: Link<P>,
    context: NavContext<Deps>
  ) => Value | Redirect | Promise<Value | Redirect>;
  readonly resolve?: (
    link: Link<P>,
    context: {
      readonly signal: AbortSignal;
      readonly deps: Deps;
      readonly disposition: Disposition;
    }
  ) => ResolveOutcome | Promise<ResolveOutcome>;
}

export interface EntrypointDeclaration<P, Value> {
  readonly kind: "entrypoint";
  /** Throws `EntrypointLinkBeforeDiscoveryError` before the catalog that holds it is built. */
  readonly link: (params?: P) => Link<P>;
  /** The location text; throws `EntrypointLinkWithoutIdentityError` when params are not plain data. */
  readonly uri: (params?: P) => string;
  readonly is: (link: Link | null | undefined) => link is Link<P>;
  /** Type-only: never present at runtime. */
  readonly "~types"?: { readonly value: Value };
}

/** Any declaration, whatever its params and value: what the `...Of` helpers take. */
export interface AnyEntrypoint {
  readonly kind: "entrypoint";
  readonly link: (params?: never) => Link<unknown>;
  readonly "~types"?: { readonly value: unknown };
}

/** The links a declaration makes: `LinkOf<typeof chat>`. */
export type LinkOf<D extends AnyEntrypoint> = ReturnType<D["link"]>;

/** A declaration's params. */
export type ParamsOf<D extends AnyEntrypoint> = LinkOf<D>["params"];

/** What a declaration's loader resolves: its view's `preloaded`. */
export type PreloadedOf<D extends AnyEntrypoint> = NonNullable<
  D["~types"]
>["value"];

/**
 * The options as the runtime holds them, erased. Method syntax keeps their parameters bivariant, so a typed
 * declaration's loader stands in for an erased one.
 */
/* oxlint-disable typescript/method-signature-style -- method syntax is what keeps these parameters bivariant */
export interface EntrypointShape {
  readonly id?: unknown;
  readonly index?: unknown;
  readonly params?: unknown;
  readonly tileset?: unknown;
  readonly viewBoundary?: unknown;
  availability?(facts: unknown, link: Link): Availability;
  preload?(link: Link, context: NavContext<unknown>): unknown;
  loader?(link: Link, context: NavContext<unknown>): unknown;
  resolve?(
    link: Link,
    context: {
      readonly signal: AbortSignal;
      readonly deps: unknown;
      readonly disposition: Disposition;
    }
  ): unknown;
}
/* oxlint-enable typescript/method-signature-style */

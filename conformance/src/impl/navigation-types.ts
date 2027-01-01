// Navigation contract for `@usespice/navigation`.
// Same rules as types.ts: no unique symbols, no `infer`, so a separately declared implementation satisfies these
// types structurally. One exception to property signatures: members that take values the implementation itself made
// (its catalog, app, runtime commands, history records, layouts) use method syntax, because method parameters compare
// bivariantly; an implementation's richer types for those values still satisfy the contract's minimal ones.
import type { StandardSchemaV1 } from "@standard-schema/spec";
import type {
  AnchorHTMLAttributes,
  ComponentType,
  MouseEvent,
  ReactNode,
} from "react";

import type {
  Clock,
  ErrorClass,
  Measures,
  ReadableStore,
  StoreRegistry,
  Unsubscribe,
} from "@/impl/types";

// ---- links and outcomes (01b 2.3)

export interface Link<P = unknown> {
  readonly entrypointId: string;
  readonly surface: string;
  readonly params: P;
}
export type HistoryMode = "push" | "replace";
/** Outcomes a `resolve` hook or loader returns; opaque values made by `redirect`, `external` and `handled`. */
export interface Redirect {
  readonly link: Link;
  readonly history: HistoryMode;
}
export interface External {
  readonly url: string;
}
export type Handled = object;
export type ParseFailure =
  | "not-a-string"
  | "empty"
  | "over-length"
  | "grammar"
  | "surface"
  | "entrypoint"
  | "params-undeclared"
  | "params-json"
  | "params-schema"
  | "params-async-schema";
export type ParsedLocation =
  | { readonly ok: true; readonly link: Link; readonly text: string }
  | {
      readonly ok: false;
      readonly reason: ParseFailure;
      readonly issues?: readonly StandardSchemaV1.Issue[];
    };

// ---- availability (01b 2.4)

export type Availability =
  | { readonly kind: "available" }
  | { readonly kind: "hidden" }
  | { readonly kind: "retained"; readonly reason: string }
  | { readonly kind: "unavailable"; readonly reason: string };
export type AvailabilityPolicy<Facts> = (
  facts: Facts,
  link: Link
) => Availability;

// ---- entrypoints (01b 2.2, 2.3, 2.7)

export type PreloadCause = "open" | "restore" | "prepare" | "intent";
export interface NavContext<Deps> {
  readonly signal: AbortSignal;
  readonly deps: Deps;
  readonly cause: PreloadCause;
}
export type Disposition = string;
export interface TilesetRouteConfig {
  readonly inherit?: readonly string[];
  readonly history?: "location" | "tab" | { readonly tab: "shown" };
  readonly close?: "neighbour" | "recent" | "row-recent";
  readonly maxRows?: number;
  readonly minPanes?: number;
  readonly rows?: "per-key";
  readonly reopen?: {
    readonly max: number;
    readonly existing?: "skip" | "activate";
  };
  readonly reveal?: "existing" | "none";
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
export interface TranscriptCardOptions {
  readonly placeholderHeight: number;
  readonly frame?: "timeline" | "message";
  readonly icon?: unknown;
}
export interface TranscriptCardDeclaration extends TranscriptCardOptions {
  readonly kind: "transcript-card";
}
/** Props of a `view.tsx` default export. */
export interface ViewProps<P, Value> {
  readonly params: P;
  readonly preloaded: Value;
}
/** Props of a `layout.tsx` default export. */
export interface LayoutProps {
  readonly activeChild: EntrypointDeclaration<unknown, unknown> | null;
  readonly children: ReactNode;
}
/** Props of an `error.tsx` default export. */
export interface ErrorViewProps {
  readonly error: unknown;
  readonly failed: "view" | "layout";
  readonly retry: () => void;
}

// ---- surfaces and catalog (01b 2.1, 2.2)

export type SlotKind = "single" | "stack";
export type Surfaces = Readonly<Record<string, SlotKind>>;
type SlotOptions<T> = Readonly<Record<string, T>>;
export interface SurfaceOptions {
  readonly retain?: SlotOptions<number>;
  readonly follow?: SlotOptions<string>;
  readonly keep?: SlotOptions<
    number | { readonly max?: number; readonly idleMs?: number }
  >;
  readonly covers?: SlotOptions<readonly string[]>;
  readonly persist?: SlotOptions<boolean>;
}
/** A record like the ones `import.meta.glob` produces: eager modules are objects, lazy ones loader functions. */
export interface CatalogModule {
  readonly path: string;
  readonly module: unknown;
}
export interface CatalogEntry {
  readonly kind: "entrypoint";
  readonly id: string;
  readonly feature: string;
  readonly label: string;
  /** Entrypoint ids from the outermost ancestor down to this entry, inclusive. */
  readonly path: readonly string[];
  readonly surface: string;
  readonly index?: true;
  readonly budgetId: string;
  readonly sourcePath: string;
  readonly tileset?: boolean | "route";
  readonly viewBoundary?: string;
}
/** A discovered `<feature>/cards/<entryKind>/<entryType>/card.ts` with its lazy `view.tsx`. */
export interface TranscriptCardEntry {
  readonly kind: "transcript-card";
  readonly feature: string;
  readonly entryKind: string;
  readonly entryType: string;
  /** `<entryKind>:<entryType>`: what a transcript row dispatches on. */
  readonly protocolKey: string;
  readonly placeholderHeight: number;
  readonly frame: "timeline" | "message";
  readonly icon?: unknown;
  readonly sourcePath: string;
}
export interface Catalog {
  readonly entrypoints: readonly CatalogEntry[];
  readonly entrypointsById: Readonly<Record<string, CatalogEntry>>;
  readonly transcriptCards: readonly TranscriptCardEntry[];
  readonly transcriptCardsByProtocolKey: Readonly<
    Record<string, TranscriptCardEntry>
  >;
  readonly surfaces: Surfaces;
}

// ---- tiles (01b 2.9)

export type Panes =
  | {
      readonly kind: "split";
      readonly direction: "row" | "column";
      readonly ratio?: number;
      readonly children: readonly [Panes, Panes];
    }
  | {
      readonly kind: "pane";
      readonly id: string;
      readonly window: string;
      readonly tabs: readonly Link[];
      readonly active: number;
      readonly previews?: Readonly<Record<string, string>>;
    };
export type PaneNode = Extract<Panes, { readonly kind: "pane" }>;
export interface TileLayout {
  readonly id: string;
  readonly name: string;
  readonly panes: Panes;
  readonly route?: Link;
  readonly focus?: string;
  readonly lastShown?: number;
  readonly key?: string;
}
export interface TileRow {
  readonly layout: TileLayout;
  readonly focus: string;
}
export interface TileDrop {
  readonly kind: string;
  readonly reason?: string;
  readonly [detail: string]: unknown;
}
export interface TilesetReader {
  readonly index: ReadableStore<readonly string[]>;
  readonly focused: ReadableStore<string | null>;
  readonly row: (tilesetId: string) => ReadableStore<TileRow | null>;
  readonly settled: () => Promise<unknown>;
}

// ---- state, history, runtime (01b 2.5, 2.6, 2.8)

export type Committed = Link | null | readonly Link[];
export interface SlotState {
  readonly committed: Committed;
  readonly pending: {
    readonly link: Link;
    readonly ticket: number;
    readonly resolving?: true;
  } | null;
}
export type HistoryEntry = Readonly<Record<string, unknown>> & {
  readonly key: string;
  readonly openedOver?: string;
};
export type NavCause =
  | "boot"
  | "open"
  | "replace"
  | "close"
  | "back"
  | "forward"
  | "restore";
export interface CanonicalState {
  readonly surfaces: Readonly<Record<string, SlotState>>;
  readonly recent: Readonly<Record<string, readonly Link[]>>;
  readonly history: {
    readonly entries: readonly HistoryEntry[];
    readonly index: number;
  };
  readonly follow: Readonly<
    Record<string, readonly (readonly [key: string, committed: Committed])[]>
  >;
  readonly followKeys: Readonly<Record<string, string | null>>;
  readonly idle: Readonly<Record<string, Committed>>;
  readonly kinds: Surfaces;
  readonly cause: NavCause;
  readonly revisions: Readonly<Record<string, number>>;
}
/** What React and the `navigation` store see: one field per slot plus these. */
export type PresentedState = Readonly<Record<string, unknown>> & {
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly cause: NavCause;
  readonly pending: Readonly<Record<string, boolean>>;
};
export interface NavigationCommand {
  readonly kind: string;
  readonly [field: string]: unknown;
}
export type NavigationEvent =
  | { readonly kind: "default"; readonly command: NavigationCommand }
  | { readonly kind: "transition"; readonly types: readonly string[] };
export interface NavigationStore {
  readonly getState: () => PresentedState;
  readonly getCanonicalSnapshot: () => CanonicalState;
  // Method syntax: an implementation may type `command` as its own union of the 14 commands.
  preview(command: NavigationCommand): CanonicalState;
  dispatch(command: NavigationCommand, kind?: "default" | "transition"): void;
  readonly subscribe: (
    listener: (event: NavigationEvent) => void
  ) => Unsubscribe;
}
export type NavOutcome = "presented" | "dropped";
export type Side = "left" | "right" | "top" | "bottom";
export interface OpenOptions {
  readonly history?: HistoryMode;
  readonly disposition?: Disposition;
  readonly pane?: string;
  readonly side?: Side;
  readonly activate?: boolean;
  readonly index?: number;
  readonly preview?: string;
  readonly key?: string;
  readonly reveal?: "existing";
}
export interface NavigationActions extends TilesetActions {
  readonly open: (link: Link, options?: OpenOptions) => Promise<NavOutcome>;
  readonly replace: (link: Link) => Promise<NavOutcome>;
  readonly prepare: (
    link: Link,
    options?: { readonly cause?: PreloadCause }
  ) => () => void;
  readonly invalidate: (link: Link | string) => void;
  readonly push: (link: Link) => void;
  readonly pop: (slot: string) => Promise<NavOutcome>;
  readonly close: (
    slot: string,
    options?: { readonly history?: HistoryMode }
  ) => Promise<NavOutcome>;
  readonly dismiss: (slot: string) => void;
  readonly back: () => Promise<NavOutcome>;
  readonly forward: () => Promise<NavOutcome>;
  readonly goTo: (target: number | string) => Promise<NavOutcome>;
  readonly rekey: (
    slot: string,
    change: { readonly from: string; readonly to: string }
  ) => void;
}
/** Tile operations; on the runtime's actions they act on the focused tileset, on `tileset(id)` on that one. */
export interface TileActions {
  readonly split: (
    direction: "row" | "column",
    options?: {
      readonly side?: Side;
      readonly tab?: Link;
      readonly with?: Link;
      readonly paneId?: string;
      readonly newPaneId?: string;
      readonly focus?: boolean;
      readonly history?: HistoryMode;
    }
  ) => void;
  readonly openInPane: (
    link: Link,
    paneId: string,
    options?: {
      readonly activate?: boolean;
      readonly index?: number;
      readonly history?: HistoryMode;
    }
  ) => void;
  readonly moveTab: (
    from: { readonly paneId: string; readonly index: number },
    toPaneId: string,
    options?: { readonly index?: number; readonly history?: HistoryMode }
  ) => void;
  readonly movePane: (
    paneId: string,
    toPaneId: string,
    side: Side,
    options?: { readonly history?: HistoryMode }
  ) => void;
  readonly swapPanes: (a: string, b: string) => void;
  readonly resizeSplit: (path: readonly (0 | 1)[], ratio: number) => void;
  readonly closePane: (
    paneId: string,
    options?: { readonly remember?: boolean; readonly history?: HistoryMode }
  ) => void;
  readonly focusPane: (
    paneId: string,
    options?: { readonly history?: HistoryMode }
  ) => void;
  readonly activateTab: (
    paneId: string,
    index: number,
    options?: { readonly history?: HistoryMode }
  ) => void;
  readonly closeTab: (
    paneId: string,
    index: number,
    options?: {
      readonly successor?: TilesetRouteConfig["close"] | number;
      readonly history?: HistoryMode;
      readonly remember?: boolean;
    }
  ) => void;
  readonly pinTab: (paneId: string, index: number) => void;
  readonly restoreFocus: (position: {
    readonly pane: string;
    readonly tab: string | null;
    readonly index?: number;
    readonly preview?: string;
  }) => void;
  readonly setPanes: (
    panes: Panes,
    options?: { readonly focus?: string; readonly history?: HistoryMode }
  ) => void;
}
export interface TilesetActions extends TileActions {
  /** Tile actions scoped to one tileset. */
  readonly tileset: (tilesetId: string) => TileActions;
  /** Tile actions scoped to the tileset a slot shows. */
  readonly tilesetOn: (slot: string) => TileActions;
  /** Creates a tileset for `tab` laid out as `panes` (opening its route unless `open: false`); null if `tab` cannot be a tab. */
  readonly createTileset: (
    tab: Link,
    panes: Panes,
    options?: {
      readonly focus?: string;
      readonly name?: string;
      readonly open?: boolean;
    }
  ) => string | null;
  readonly createTilesetAt: (
    route: Link,
    tab: Link,
    options?: {
      readonly paneId?: string;
      readonly name?: string;
      readonly open?: boolean;
    }
  ) => boolean;
  readonly closeTileset: (tilesetId: string) => void;
  readonly closeTabs: (link: Link) => void;
  readonly retargetTabs: (
    from: Link,
    to: Link,
    options?: { readonly tilesets?: readonly string[] }
  ) => void;
  readonly reopenClosedTab: (options?: {
    readonly tilesets?: readonly string[];
  }) => boolean;
}

export interface EntrypointError {
  readonly entrypointId: string;
  readonly surface: string;
  readonly phase: "preload" | "render" | "availability" | "chunk_load";
  readonly source?: "loader" | "resolve";
  readonly error: unknown;
}
export interface HistoryRecord {
  readonly entries: readonly HistoryEntry[];
  readonly index: number;
  readonly follow?: CanonicalState["follow"];
}
export interface RuntimeOptions<Facts, Deps> {
  readonly facts: ReadableStore<Facts>;
  readonly deps?: Deps;
  readonly follow?: Readonly<Record<string, (link: Link) => string | null>>;
  readonly resolveLink?: (link: Link) => Link;
  readonly openInHost?: (link: Link) => boolean;
  readonly onEntrypointError: (error: EntrypointError) => void;
  readonly openExternal?: (
    url: string,
    context: { readonly disposition: Disposition }
  ) => void;
  readonly history?: {
    readonly load: () => Promise<HistoryRecord | null>;
    readonly save: (record: HistoryRecord) => void;
    readonly onLoadError?: (error: unknown) => void;
  };
  readonly tilesets?: {
    readonly load: () => Promise<readonly TileLayout[] | null>;
    readonly save: (layouts: readonly TileLayout[]) => void;
    readonly onLoadError?: (error: unknown) => void;
    readonly onSaveError?: (error: unknown) => void;
  };
}
export interface NavigationRuntime {
  readonly catalog: Catalog;
  readonly store: NavigationStore;
  /** The `navigation` store: what React committed while a presenter is attached, else canonical. */
  readonly navigation: ReadableStore<PresentedState>;
  readonly actions: NavigationActions;
  readonly tilesets: TilesetReader;
  readonly slots: {
    readonly show: (slot: string) => void;
    readonly hide: (slot: string) => void;
  };
}

// ---- codecs (01b 2.8, 2.9)

export interface HistoryDrop {
  readonly kind: string;
  readonly reason?: string;
  readonly [detail: string]: unknown;
}
export interface DecodedHistory {
  readonly history: HistoryRecord | null;
  readonly dropped: readonly HistoryDrop[];
}
export interface ParsedTileSet {
  readonly layout: TileLayout | null;
  readonly dropped: readonly TileDrop[];
}

// ---- app and React (01b 2.10-2.12)

export interface LinkPolicy {
  readonly toUrl?: (link: Link) => string | null;
  readonly fromUrl?: (href: string) => Link | null;
  readonly openExternal?: (
    url: string,
    context: { readonly disposition: Disposition }
  ) => void;
  readonly modifiedClick?: (context: {
    readonly to: Link | null;
    readonly href: string;
    readonly event: MouseEvent;
  }) => "browser" | "app";
  readonly disposition?: (event: MouseEvent) => Disposition;
}
/**
 * What an app's render tracing reports, normalized across the implementations' sinks (`traceRenders`). A boundary is
 * the entrypoint id of a view, `layout:<id>` of a layout, `<boundary>#<tile identity>` inside `<Spice.Tile>`, or
 * `home` for the home view.
 */
export type RenderTraceEvent =
  | { readonly kind: "render"; readonly boundary: string }
  | {
      readonly kind: "fallback-shown";
      readonly boundary: string;
      /** The entrypoint whose loading view shows. */
      readonly entrypoint: string;
    }
  | { readonly kind: "fallback-dismissed"; readonly boundary: string }
  | { readonly kind: "view-dismissed"; readonly boundary: string }
  /** Once, when the first workspace or home boundary commits. */
  | { readonly kind: "first-presented" };
/** An implementation's render-tracing sink, made by `traceRenders`; only ever handed back to `createSpiceApp`. */
export type RenderTracing = object;

export interface SpiceAppOptions<Facts, Deps> {
  readonly surfaces?: Surfaces;
  readonly links?: LinkPolicy;
  readonly navigation: RuntimeOptions<Facts, Deps>;
  readonly stores?: StoreRegistry;
  readonly clock?: Clock;
  readonly tracing?: RenderTracing;
}
export interface SpiceApp {
  readonly catalog: Catalog;
  readonly runtime: NavigationRuntime;
  readonly stores?: StoreRegistry;
  readonly links?: LinkPolicy;
  /**
   * The app's tracing sink once attached: the `tracing` option, else the one a session record on globalThis composes,
   * else null.
   */
  readonly tracing?: Promise<unknown> | null;
}
export interface SlotTransition {
  readonly enter?: string;
  readonly exit?: string;
  readonly update?: string;
}
export interface SpiceComponents {
  Root(props: {
    readonly app: SpiceApp;
    readonly home?: ComponentType;
    readonly children?: ReactNode;
  }): ReactNode;
  readonly Workspace: (props: {
    readonly transition?: SlotTransition;
  }) => ReactNode;
  readonly Overlay: (props: {
    readonly transition?: SlotTransition;
  }) => ReactNode;
  readonly Slot: (props: { readonly name: string }) => ReactNode;
  Tile(props: { readonly link: Link; readonly active: boolean }): ReactNode;
}
export type LinkProps = {
  readonly to?: Link;
  readonly href?: string;
  readonly prepare?: boolean;
  readonly replace?: boolean;
  readonly onOpen?: (event: MouseEvent, disposition: Disposition) => void;
} & AnchorHTMLAttributes<HTMLAnchorElement>;
export interface LeaveGuard {
  readonly active: boolean;
  readonly confirm: (signal: AbortSignal) => boolean | Promise<boolean>;
}

/**
 * What `useAppNavigation()` returns: the actions except `rekey` (that one lives on `runtime.actions`), the presented
 * workspace and overlay, pending flags for every declared slot, and the history flags and cause.
 */
export type AppNavigation = Omit<NavigationActions, "rekey"> & {
  readonly workspace: Committed;
  readonly overlay: Committed;
  readonly pending: Readonly<Record<string, boolean>>;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly cause: NavCause;
};

export interface TileTrace {
  readonly kind: "open" | "activate";
  readonly tilesetId: string;
  readonly link: string;
  readonly boundary: string;
  readonly startMs: number;
  readonly commitMs: number;
  readonly presentedMs: number;
}

export interface RpcTrace {
  readonly rpc: readonly {
    readonly edge: string;
    readonly method: string;
    readonly ok: boolean;
    readonly failureCode: string | null;
    readonly startMs: number;
    readonly durationMs: number;
  }[];
  readonly dropped: number;
}

export interface NavigationApi {
  readonly createTileTraceSink: (options: {
    readonly onTrace: (trace: TileTrace) => void;
    readonly tileActivations?: boolean;
    readonly requestFrame?: ((callback: FrameRequestCallback) => void) | null;
  }) => RenderTracing;
  readonly createRpcMeasureTap: (options: {
    readonly clock?: Clock;
    readonly quietMs: number;
    readonly onTrace: (trace: RpcTrace) => void;
  }) => Measures & {
    readonly active: boolean;
    readonly start: () => void;
    readonly touch: () => void;
    readonly finish: () => void;
  };
  readonly installRenderTraceHookStub: (
    host: object | undefined,
    sampleRate: number
  ) => void;
  readonly renderTraceHookStubKey: string;
  readonly redirect: (
    link: Link,
    options?: { readonly history?: HistoryMode }
  ) => Redirect;
  readonly external: (url: string) => External;
  readonly handled: () => Handled;
  readonly sameLink: (
    a: Link | null | undefined,
    b: Link | null | undefined
  ) => boolean;
  readonly locationText: (link: Link) => string | null;
  parseLocation(catalog: Catalog, text: unknown): ParsedLocation;

  readonly available: () => Availability;
  readonly hidden: () => Availability;
  readonly retained: (reason: string) => Availability;
  readonly unavailable: (reason: string) => Availability;
  readonly evaluateEntrypointAvailability: <Facts>(
    policies: readonly {
      readonly id: string;
      readonly availability: AvailabilityPolicy<Facts>;
    }[],
    facts: Facts,
    onError: (id: string, error: unknown) => void,
    link: Link
  ) => Availability;

  readonly defineEntrypoint: <
    P = undefined,
    Value = undefined,
    Deps = unknown,
    Facts = unknown,
  >(
    options?: EntrypointOptions<P, Value, Deps, Facts>
  ) => EntrypointDeclaration<P, Value>;
  readonly defineTranscriptCard: (
    options: TranscriptCardOptions
  ) => TranscriptCardDeclaration;
  readonly declareSurfaces: (
    kinds: Surfaces,
    options?: SurfaceOptions
  ) => Surfaces;
  readonly buildCatalogFromModules: (
    modules: readonly CatalogModule[],
    options?: {
      readonly surfaces?: Surfaces;
      /** Known transcript entry kinds and their types; cards claiming others fail discovery. */
      readonly transcriptCardSchema?: ReadonlyMap<string, ReadonlySet<string>>;
    }
  ) => Catalog;
  /**
   * Loads a discovered card's `view.tsx` and resolves with its default export, the card's component. Typed `unknown`
   * because its props belong to the card's transcript entry.
   */
  loadTranscriptCard?(card: TranscriptCardEntry): Promise<unknown>;
  /** A tracing sink for `createSpiceApp(..., { tracing })` that reports to `listener`. */
  readonly traceRenders?: (
    listener: (event: RenderTraceEvent) => void
  ) => RenderTracing;

  createNavigationRuntime<Facts, Deps>(
    catalog: Catalog,
    options: RuntimeOptions<Facts, Deps>,
    extra?: { readonly clock?: Clock }
  ): NavigationRuntime;
  readonly MAX_REDIRECT_HOPS: number;
  readonly HISTORY_CODEC_VERSION: number;
  readonly TILESET_CODEC_VERSION: number;
  encodeHistory(catalog: Catalog, history: HistoryRecord): unknown;
  decodeHistory(catalog: Catalog, raw: unknown): DecodedHistory;
  encodeTileSet(layout: TileLayout): unknown;
  parseTileSet(catalog: Catalog, raw: unknown): ParsedTileSet;
  listTilePanes(panes: Panes): readonly PaneNode[];
  focusedTileTab(row: TileRow | null): Link | null;

  // Method syntax: `options.tracing` is a sink the implementation made (`traceRenders`).
  createSpiceApp<Facts, Deps>(
    modules: readonly CatalogModule[],
    options: SpiceAppOptions<Facts, Deps>
  ): SpiceApp;
  readonly Spice: SpiceComponents;
  readonly Link: (props: LinkProps) => ReactNode;
  readonly EntrypointBoundary: ComponentType<{
    readonly resetKey: unknown;
    readonly failed?: "view" | "layout";
    readonly Fallback?: ComponentType<ErrorViewProps>;
    readonly onRetry?: () => void;
    readonly onCaught: (error: unknown, componentStack: string | null) => void;
    readonly children?: ReactNode;
  }>;
  readonly useAppNavigation: () => AppNavigation;
  readonly useNavigationActions: () => NavigationActions;
  readonly useNavigationRuntime: () => NavigationRuntime;
  readonly useLeaveGuard: (guard: LeaveGuard) => void;
  readonly useMountedTiles: (slot: string) => readonly string[];
  readonly workspaceIsHome: (link: Link | null | undefined) => boolean;

  readonly RedirectLimitError: ErrorClass;
  readonly RedirectTargetFailedError: ErrorClass;
  readonly RedirectTargetUnavailableError: ErrorClass;
  readonly RetargetDeclinedError: ErrorClass;
  readonly HomeAndIndexError: ErrorClass;
  readonly SlotNotDeclaredError: ErrorClass;
  readonly CatalogValidationError: ErrorClass;
}

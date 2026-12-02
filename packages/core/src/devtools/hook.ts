import { DEVTOOLS_HOOK_GLOBAL } from "@/brand";
import type { StoreDeclaration, StoreRegistry } from "@/registry/types";
import type { CommitKind, HoldableStore, Unsubscribe } from "@/store/types";

export interface StoreTarget {
  readonly kind: "store";
  readonly family: "named" | "resource";
  readonly name: string;
  readonly store: HoldableStore<unknown>;
  readonly subscribers: () => number;
}

export interface DerivedInspection {
  readonly state: "computed" | "stale";
  /** The version of the last computed value; reading it never recomputes. */
  readonly version: number;
  readonly recomputes: number;
  readonly lastCommit: CommitKind | null;
  readonly value: unknown;
  readonly subscribers: number;
}

export interface DerivedStoreTarget {
  readonly kind: "derived-store";
  readonly name: string;
  readonly store: HoldableStore<unknown>;
  readonly dependencies: () => readonly string[];
  readonly inspect: () => DerivedInspection;
  readonly watchRecomputes: (listener: () => void) => Unsubscribe;
}

export interface RegistryTarget {
  readonly kind: "stores";
  readonly declarations: readonly StoreDeclaration[];
  readonly stores: StoreRegistry;
  /** The stack captured where `declareStore` ran, when the hook was installed by then. */
  readonly declaredAt: (declaration: StoreDeclaration) => string | null;
}

/** An entrypoint a navigation app can open. */
export interface AppEntrypoint {
  readonly id: string;
  readonly surface?: string | null;
}

/** Which view an event is about. */
export interface RenderSubject {
  /**
   * The entrypoint id of a view, `layout:<id>` of its layout, `<boundary>#<link>` inside a tile (the tab's location
   * text), or `home` for the home view.
   */
  readonly boundary: string;
  /** The view's or layout's entrypoint; null for the home view. */
  readonly entrypoint: string | null;
  /** `<slot>:<feature>[/<segments>]` (`layout:` before it for a layout), or `home`: what budgets are keyed by. */
  readonly budgetId: string;
  readonly slot: string;
  /** The view's location text (null for the home view and for a link without one). */
  readonly link: string | null;
}

/** How long a view took to render or load, and whether that broke its budget. Times are `performance.now()` ms. */
export type RenderEvent =
  /** A `<Profiler>` commit of the view (React reports these in development and profiling builds only). */
  | (RenderSubject & {
      readonly kind: "render";
      readonly phase: "mount" | "update" | "nested-update";
      readonly startMs: number;
      readonly actualMs: number;
      readonly baseMs: number;
      readonly budgetMs: number | null;
      readonly overBudget: boolean;
    })
  /** The view's loading fallback was inserted; its dismissal carries the same id. */
  | (RenderSubject & {
      readonly kind: "fallback-shown";
      readonly id: number;
      readonly atMs: number;
    })
  /** The fallback left because the view committed (or the view went away). */
  | (RenderSubject & {
      readonly kind: "fallback-dismissed";
      readonly id: number;
      readonly atMs: number;
      readonly durationMs: number;
      readonly budgetMs: number | null;
      readonly overBudget: boolean;
    })
  /** The first workspace view (or home) committed: how long after the app was created. */
  | (RenderSubject & {
      readonly kind: "first-presented";
      readonly startMs: number;
      readonly atMs: number;
    })
  /** The view unmounted, or its `<Activity>` hid it. */
  | (RenderSubject & {
      readonly kind: "view-dismissed";
      readonly atMs: number;
    });

/** A navigation app: where it is, what it can open, and (when it allows it) a way to open a location. */
export interface AppTarget {
  readonly kind: "app";
  readonly name: string;
  readonly currentLocation: () => unknown;
  readonly entrypoints?: () => readonly AppEntrypoint[];
  readonly openLocation?: (location: string) => unknown;
  /** Calls `listener` whenever the location changes. */
  readonly watchLocation?: (listener: () => void) => Unsubscribe;
  /** Milliseconds per budget id: a render or a loading fallback past its budget is over budget. */
  readonly budgets?: () => Readonly<Record<string, number>>;
  /** Streams render events while watched; nothing is built while nobody is. */
  readonly watchRenders?: (
    listener: (event: RenderEvent) => void
  ) => Unsubscribe;
}

/** One side of an rpc edge: the process serving it, or one calling it. */
export interface RpcEdgeTarget {
  readonly kind: "rpc-edge";
  readonly name: string;
  readonly role: "serve" | "bridge";
  readonly methods: readonly string[];
}

export type DevtoolsTarget =
  | StoreTarget
  | DerivedStoreTarget
  | RegistryTarget
  | AppTarget
  | RpcEdgeTarget;

/** What a devtools agent installs as `globalThis.__SPICE_DEVTOOLS_HOOK__` before the app loads. */
export interface DevtoolsHook {
  readonly version: 1;
  readonly register: (target: DevtoolsTarget) => Unsubscribe;
}

const isHook = (value: unknown): value is DevtoolsHook =>
  typeof value === "object" &&
  value !== null &&
  "version" in value &&
  value.version === 1 &&
  "register" in value &&
  typeof value.register === "function";

/** The installed hook, or null. Read at creation time so an absent hook costs one property lookup. */
export const devtoolsHook = (): DevtoolsHook | null => {
  const candidate: unknown = Object.getOwnPropertyDescriptor(
    globalThis,
    DEVTOOLS_HOOK_GLOBAL
  )?.value;
  return isHook(candidate) ? candidate : null;
};

/** Registers with the hook when one is installed; the release is null otherwise. */
export const registerDevtools = (
  target: () => DevtoolsTarget
): Unsubscribe | null => devtoolsHook()?.register(target()) ?? null;

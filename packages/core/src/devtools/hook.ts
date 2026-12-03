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

/** A navigation app: where it is, what it can open, and (when it allows it) a way to open a location. */
export interface AppTarget {
  readonly kind: "app";
  readonly name: string;
  readonly currentLocation: () => unknown;
  readonly entrypoints?: () => readonly AppEntrypoint[];
  readonly openLocation?: (location: string) => unknown;
  /** Calls `listener` whenever the location changes. */
  readonly watchLocation?: (listener: () => void) => Unsubscribe;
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

/** What a devtools agent installs as `globalThis.__ORNI_DEVTOOLS_HOOK__` before the app loads. */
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

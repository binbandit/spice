import type {
  HoldableStore,
  ReadableStore,
  ResourceSnapshot,
  StoreDeclaration,
} from "@dune/core";

/** Anything the binding treats as a resource: a snapshots store plus a Suspense thenable for the shown snapshot. */
export interface ResourceLike<T> {
  readonly snapshots: ReadableStore<ResourceSnapshot<T>>;
  readonly promise: () => PromiseLike<unknown>;
}

export const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null;

export const isStoreLike = (value: unknown): value is ReadableStore<unknown> =>
  isObject(value) &&
  "get" in value &&
  typeof value.get === "function" &&
  "version" in value &&
  "subscribeCommits" in value;

export const isHoldable = (
  store: ReadableStore<unknown>
): store is HoldableStore<unknown> =>
  "holdCommits" in store && "observeWork" in store;

export const isResourceLike = (
  value: unknown
): value is ResourceLike<unknown> =>
  isObject(value) &&
  "snapshots" in value &&
  isStoreLike(value.snapshots) &&
  "promise" in value &&
  typeof value.promise === "function";

export const isDeclaration = (value: unknown): value is StoreDeclaration =>
  isObject(value) &&
  "kind" in value &&
  value.kind === "store" &&
  "name" in value &&
  typeof value.name === "string" &&
  "dependencies" in value;

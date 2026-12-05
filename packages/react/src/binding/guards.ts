import { isReadableStore } from "@usespice/core";
import type { ReadableStore, ResourceSnapshot } from "@usespice/core";

/** Anything the binding treats as a resource: a snapshots store plus a Suspense thenable for the shown snapshot. */
export interface ResourceLike<T> {
  readonly snapshots: ReadableStore<ResourceSnapshot<T>>;
  readonly promise: () => PromiseLike<unknown>;
}

export const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null;

export const isResourceLike = (
  value: unknown
): value is ResourceLike<unknown> =>
  isObject(value) &&
  "snapshots" in value &&
  isReadableStore(value.snapshots) &&
  "promise" in value &&
  typeof value.promise === "function";

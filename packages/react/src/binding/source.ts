import { isReadableStore } from "@usespice/core";
import type {
  ReadableStore,
  StoreDeclaration,
  StoreRegistry,
} from "@usespice/core";

import { isObject, isResourceLike } from "@/binding/guards";
import type { ResourceLike } from "@/binding/guards";
import { PendingRead } from "@/binding/pending-read";
import { StoresProviderMissingError } from "@/stores-provider-missing-error";

/** A handle exposing a store as `value`. */
export interface StoreHandle {
  readonly value: ReadableStore<unknown>;
}

/** A handle exposing a resource store as `value`. */
export interface ResourceHandle {
  readonly value: ResourceLike<unknown>;
}

/** A source given directly or through the declaration that creates it (resolved by `StoresProvider`). */
export type Declared<S> = S | StoreDeclaration<string, S>;

// The hooks are overload sets whose type parameter is the whole source type, read back with indexed access: no
// conditional types, so the types relate structurally to any separately declared copy of these shapes.

/** What a store reads as. */
export type StoreValue<S extends ReadableStore<unknown>> = ReturnType<S["get"]>;

/** What a handle reads as: its `value` store's value. */
export type HandleValue<H extends StoreHandle> = ReturnType<H["value"]["get"]>;

/** What a resource reads as: its settled snapshot. */
export type SettledOf<R extends ResourceLike<unknown>> = Exclude<
  ReturnType<R["snapshots"]["get"]>,
  { readonly status: "loading" }
>;

/** What a resource handle reads as: its resource's settled snapshot. */
export type ResourceHandleValue<H extends ResourceHandle> = SettledOf<
  H["value"]
>;

/** A resolved source: the binding subscribes to the store (a resource's snapshots) and reads through the target. */
export type Target = ReadableStore<unknown> | ResourceLike<unknown>;

export const resolveDeclaration = (
  registry: StoreRegistry | null,
  declaration: StoreDeclaration
): unknown => {
  if (registry === null) {
    throw new StoresProviderMissingError(declaration.name);
  }
  return registry.get(declaration);
};

export const targetOf = (source: unknown, hook: string): Target => {
  if (isResourceLike(source) || isReadableStore(source)) {
    return source;
  }
  const inner =
    isObject(source) && "value" in source ? source.value : undefined;
  if (isResourceLike(inner) || isReadableStore(inner)) {
    return inner;
  }
  throw new TypeError(
    `${hook} needs a store, a resource store or a handle with a value store; reach other objects through useStoreHandle`
  );
};

export const storeOf = (target: Target): ReadableStore<unknown> =>
  isResourceLike(target) ? target.snapshots : target;

const pendingReads = new WeakMap<PromiseLike<unknown>, PendingRead>();

const isFulfilled = (
  thenable: PromiseLike<unknown>
): thenable is PromiseLike<unknown> & { readonly value: unknown } =>
  "status" in thenable &&
  thenable.status === "fulfilled" &&
  "value" in thenable;

/**
 * The snapshot a render shows. A resource shows its settled snapshot; while it reloads with a previous value it
 * keeps showing the last settled one; with nothing settled the read is pending and the render suspends.
 */
export const readTarget = (target: Target): unknown => {
  if (!isResourceLike(target)) {
    return target.get();
  }
  const snapshot = target.snapshots.get();
  if (snapshot.status !== "loading") {
    return snapshot;
  }
  const thenable = target.promise();
  if (isFulfilled(thenable)) {
    return thenable.value;
  }
  let pending = pendingReads.get(thenable);
  if (pending === undefined) {
    pending = new PendingRead(thenable);
    pendingReads.set(thenable, pending);
  }
  return pending;
};

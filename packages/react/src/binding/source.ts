import { isReadableStore } from "@dune/core";
import type {
  ReadableStore,
  Settled,
  StoreDeclaration,
  StoreRegistry,
} from "@dune/core";

import { isObject, isResourceLike } from "@/binding/guards";
import type { ResourceLike } from "@/binding/guards";
import { PendingRead } from "@/binding/pending-read";
import { StoresProviderMissingError } from "@/stores-provider-missing-error";

/** What `useStoreValue` accepts: a declaration (through `StoresProvider`), a store, a resource, or `{ value: store }`. */
export type StoreSource =
  | StoreDeclaration
  | ReadableStore<unknown>
  | ResourceLike<unknown>
  | { readonly value: ReadableStore<unknown> };

/** What a source reads as: a resource reads as its settled snapshot. */
export type SourceValue<Source> = unknown extends Source
  ? unknown
  : Source extends StoreDeclaration<string, infer Created>
    ? SourceValue<Created>
    : Source extends ResourceLike<infer T>
      ? Settled<T>
      : Source extends ReadableStore<infer T>
        ? T
        : Source extends { readonly value: ReadableStore<infer T> }
          ? T
          : never;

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

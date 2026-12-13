import {
  isReadableStore,
  isStoreDeclaration,
  createStore,
  ensureMember,
} from "@usespice/core";
import type { ReadableStore, StoreFamily } from "@usespice/core";
import { useContext, useMemo } from "react";

import { isObject, isResourceLike } from "@/binding/guards";
import type { ResourceLike } from "@/binding/guards";
import type { Equality, Selector } from "@/binding/shown";
import { resolveDeclaration, targetOf } from "@/binding/source";
import type {
  Declared,
  HandleValue,
  ResourceHandle,
  ResourceHandleValue,
  SettledOf,
  StoreHandle,
  StoreValue,
} from "@/binding/source";
import { useBoundValue } from "@/binding/store-binding";
import { StoresContext } from "@/stores-context";

/** A store holding a family, or a handle exposing one as `value`. */
export type FamilySource<K, M> =
  | ReadableStore<StoreFamily<K, M>>
  | { readonly value: ReadableStore<StoreFamily<K, M>> };

type Equals<T> = (a: T, b: T) => boolean;
type SnapshotOf<R extends ResourceLike<unknown>> = StoreValue<R["snapshots"]>;

const isFamily = (value: unknown): value is StoreFamily<unknown, unknown> =>
  isObject(value) &&
  "kind" in value &&
  value.kind === "store-family" &&
  "peek" in value;

const isFamilyStore = (
  store: ReadableStore<unknown>
): store is ReadableStore<StoreFamily<unknown, unknown>> =>
  isFamily(store.get());

const familyStoreOf = (
  parent: unknown,
  hook: string
): ReadableStore<StoreFamily<unknown, unknown>> => {
  const store =
    isObject(parent) && !isReadableStore(parent) && "value" in parent
      ? parent.value
      : parent;
  if (!(isReadableStore(store) && isFamilyStore(store))) {
    throw new TypeError(
      `${hook} needs a store whose value is a storeFamily, or a handle with one as value`
    );
  }
  return store;
};

// Bound while the member is absent (a read-only parent that lacks it): reads as null.
const absent = createStore(null);

// A render that switches keys re-selects the cell's older snapshot, while a member created by that render exists
// only in the parent's current value, so peeking falls back to it.
const peekWith =
  (
    parent: ReadableStore<StoreFamily<unknown, unknown>>,
    key: unknown
  ): Selector =>
  (family) =>
    (isFamily(family) ? family.peek(key) : null) ?? parent.get().peek(key);

const useMember = (parent: unknown, key: unknown, hook: string): unknown => {
  const registry = useContext(StoresContext);
  const family = familyStoreOf(
    isStoreDeclaration(parent) ? resolveDeclaration(registry, parent) : parent,
    hook
  );
  ensureMember(family, key);
  const peek = useMemo(() => peekWith(family, key), [family, key]);
  return useBoundValue(family, peek, undefined);
};

/**
 * Reads a family member: creates it during render when absent (as a transition, so the parent publishes in a
 * microtask while its value already holds the member), then binds to it like `useStoreValue`. Null only while the
 * member stays absent: a read-only parent (a derived view) or a stale membership snapshot.
 */
export function useMemberValue<
  K,
  M extends ResourceLike<unknown>,
  Selected = SettledOf<M>,
>(
  parent: Declared<FamilySource<K, M>>,
  key: K,
  selector?: (value: SettledOf<M>) => Selected,
  equals?: Equals<Selected>
): NoInfer<Selected> | null;
export function useMemberValue<
  K,
  M extends ReadableStore<unknown>,
  Selected = StoreValue<M>,
>(
  parent: Declared<FamilySource<K, M>>,
  key: K,
  selector?: (value: StoreValue<M>) => Selected,
  equals?: Equals<Selected>
): NoInfer<Selected> | null;
export function useMemberValue<
  K,
  M extends ResourceHandle,
  Selected = ResourceHandleValue<M>,
>(
  parent: Declared<FamilySource<K, M>>,
  key: K,
  selector?: (value: ResourceHandleValue<M>) => Selected,
  equals?: Equals<Selected>
): NoInfer<Selected> | null;
export function useMemberValue<
  K,
  M extends StoreHandle,
  Selected = HandleValue<M>,
>(
  parent: Declared<FamilySource<K, M>>,
  key: K,
  selector?: (value: HandleValue<M>) => Selected,
  equals?: Equals<Selected>
): NoInfer<Selected> | null;
export function useMemberValue(
  parent: unknown,
  key: unknown,
  selector?: Selector,
  equals?: Equality
): unknown {
  const member = useMember(parent, key, "useMemberValue");
  return useBoundValue(
    member === null ? absent : targetOf(member, "useMemberValue"),
    member === null ? undefined : selector,
    equals
  );
}

const snapshotsOf = (member: unknown) => {
  if (isResourceLike(member)) {
    return member.snapshots;
  }
  if (isObject(member) && "value" in member && isResourceLike(member.value)) {
    return member.value.snapshots;
  }
  throw new TypeError(
    "useMemberSnapshot needs a resource store or a handle with a resource store as value"
  );
};

/** Reads a member's snapshots directly, including loading, without starting a Suspense read. */
export function useMemberSnapshot<
  K,
  M extends ResourceLike<unknown>,
  Selected = SnapshotOf<M>,
>(
  parent: Declared<FamilySource<K, M>>,
  key: K,
  selector?: (snapshot: SnapshotOf<M>) => Selected,
  equals?: Equals<Selected>
): NoInfer<Selected> | null;
export function useMemberSnapshot<
  K,
  M extends ResourceHandle,
  Selected = SnapshotOf<M["value"]>,
>(
  parent: Declared<FamilySource<K, M>>,
  key: K,
  selector?: (snapshot: SnapshotOf<M["value"]>) => Selected,
  equals?: Equals<Selected>
): NoInfer<Selected> | null;
export function useMemberSnapshot(
  parent: unknown,
  key: unknown,
  selector?: Selector,
  equals?: Equality
): unknown {
  const member = useMember(parent, key, "useMemberSnapshot");
  return useBoundValue(
    member === null ? absent : snapshotsOf(member),
    member === null ? undefined : selector,
    equals
  );
}

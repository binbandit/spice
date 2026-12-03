import {
  isReadableStore,
  isStoreDeclaration,
  createStore,
  ensureMember,
} from "@dune/core";
import type { ReadableStore, StoreDeclaration, StoreFamily } from "@dune/core";
import { useContext, useMemo } from "react";

import { isObject } from "@/binding/guards";
import type { Equality, Selector } from "@/binding/shown";
import { resolveDeclaration, targetOf } from "@/binding/source";
import type { SourceValue } from "@/binding/source";
import { useBoundValue } from "@/binding/store-binding";
import { StoresContext } from "@/stores-context";

interface FamilyLike {
  readonly kind: "store-family";
  readonly peek: (key: never) => unknown;
}

type MemberOf<Family> = Family extends {
  readonly peek: (key: never) => infer M;
}
  ? Exclude<M, null>
  : never;
type KeyOf<Family> = Family extends { readonly peek: (key: infer K) => unknown }
  ? K
  : never;

type FamilyOf<Parent> =
  Parent extends StoreDeclaration<string, infer Created>
    ? FamilyOf<Created>
    : Parent extends ReadableStore<infer Family>
      ? Family
      : Parent extends { readonly value: ReadableStore<infer Family> }
        ? Family
        : never;

/** A store whose value is a family, a `{ value }` handle holding one, or a declaration that creates either. */
export type FamilyParent =
  | StoreDeclaration
  | ReadableStore<FamilyLike>
  | { readonly value: ReadableStore<FamilyLike> };

// TypeScript checks an overload against its implementation with type parameters erased to `any`; reading `any` as
// an unknown member keeps that check meaningful instead of collapsing the selector to `never`.
export type FamilyMember<Parent> = 0 extends 1 & Parent
  ? unknown
  : MemberOf<FamilyOf<Parent>>;
export type FamilyKey<Parent> = KeyOf<FamilyOf<Parent>>;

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
  parent: unknown
): ReadableStore<StoreFamily<unknown, unknown>> => {
  const store =
    isObject(parent) && !isReadableStore(parent) && "value" in parent
      ? parent.value
      : parent;
  if (!(isReadableStore(store) && isFamilyStore(store))) {
    throw new TypeError(
      "useMemberValue needs a store whose value is a storeFamily, or a handle with one as value"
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

/**
 * Reads a family member: creates it during render when absent (as a transition, so the parent publishes in a
 * microtask while its value already holds the member), then binds to it like `useStoreValue`. Null only while the
 * member stays absent: a read-only parent (a derived view) or a stale membership snapshot.
 */
export function useMemberValue<
  Parent extends FamilyParent,
  Selected = SourceValue<FamilyMember<Parent>>,
>(
  parent: Parent,
  key: FamilyKey<Parent>,
  selector?: (value: SourceValue<FamilyMember<Parent>>) => Selected,
  equals?: (a: Selected, b: Selected) => boolean
): Selected | null;
export function useMemberValue(
  parent: FamilyParent,
  key: unknown,
  selector?: Selector,
  equals?: Equality
): unknown {
  const registry = useContext(StoresContext);
  const family = familyStoreOf(
    isStoreDeclaration(parent) ? resolveDeclaration(registry, parent) : parent
  );
  ensureMember(family, key);
  const peek = useMemo(() => peekWith(family, key), [family, key]);
  const member = useBoundValue(family, peek, undefined);
  return useBoundValue(
    member === null ? absent : targetOf(member, "useMemberValue"),
    member === null ? undefined : selector,
    equals
  );
}

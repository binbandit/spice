import type { ReadableStore } from "@usespice/core";

import { PendingRead } from "@/binding/pending-read";
import { readTarget, storeOf } from "@/binding/source";
import type { Target } from "@/binding/source";
import { brandedSymbol } from "@/brand";

// Selectors and equalities are erased here; the public hooks keep them typed through their overloads.
export type Selector = (value: unknown) => unknown;
export type Equality = (a: unknown, b: unknown) => boolean;

const unread: unique symbol = Symbol(brandedSymbol("binding.unread"));

interface ShownBase {
  readonly store: ReadableStore<unknown>;
  readonly version: number;
  readonly selector: Selector | undefined;
}

/** One render's view of a store: the snapshot it read at `version` and what the selector made of it. */
export type Shown =
  | (ShownBase & {
      readonly kind: "value";
      readonly snapshot: unknown;
      readonly value: unknown;
    })
  | (ShownBase & {
      readonly kind: "error";
      readonly snapshot: unknown;
      readonly error: unknown;
    })
  | (ShownBase & { readonly kind: "pending"; readonly read: PendingRead });

/** Selects from `snapshot`, returning `base` itself when nothing a render would see changed. */
const select = (
  store: ReadableStore<unknown>,
  version: number,
  snapshot: unknown,
  selector: Selector | undefined,
  equals: Equality | undefined,
  base: Shown | null
): Shown => {
  if (snapshot instanceof PendingRead) {
    return base?.kind === "pending" &&
      base.store === store &&
      base.read === snapshot
      ? base
      : { kind: "pending", read: snapshot, selector, store, version };
  }
  let value: unknown;
  try {
    value = selector === undefined ? snapshot : selector(snapshot);
  } catch (error) {
    return base?.kind === "error" &&
      base.store === store &&
      Object.is(base.error, error)
      ? base
      : { error, kind: "error", selector, snapshot, store, version };
  }
  if (
    base?.kind === "value" &&
    base.store === store &&
    (equals ?? Object.is)(base.value, value)
  ) {
    return base;
  }
  return { kind: "value", selector, snapshot, store, value, version };
};

/** Reads the target now. Selector errors become error cells, so they reach error boundaries during render. */
export const evaluate = (
  target: Target,
  selector: Selector | undefined,
  equals: Equality | undefined,
  base: Shown | null
): Shown => {
  const store = storeOf(target);
  const version = store.version();
  let snapshot: unknown;
  try {
    snapshot = readTarget(target);
  } catch (error) {
    return { error, kind: "error", selector, snapshot: unread, store, version };
  }
  return select(store, version, snapshot, selector, equals, base);
};

/** Re-selects the snapshot `shown` already holds with a new selector (no new read, so no tearing). */
export const rebase = (
  shown: Shown,
  target: Target,
  selector: Selector | undefined,
  equals: Equality | undefined
): Shown => {
  if (shown.kind === "pending") {
    return shown;
  }
  if (shown.snapshot === unread) {
    return evaluate(target, selector, equals, null);
  }
  return select(
    shown.store,
    shown.version,
    shown.snapshot,
    selector,
    equals,
    shown
  );
};

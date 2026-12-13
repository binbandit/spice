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

/** Compare what a render would see without discarding a newer snapshot or version. */
export const sameSelection = (
  base: Shown,
  next: Shown,
  equals: Equality | undefined
): boolean => {
  if (base.store !== next.store) {
    return false;
  }
  switch (next.kind) {
    case "pending": {
      return base.kind === "pending" && base.read === next.read;
    }
    case "error": {
      return base.kind === "error" && Object.is(base.error, next.error);
    }
    default: {
      return (
        base.kind === "value" && (equals ?? Object.is)(base.value, next.value)
      );
    }
  }
};

const select = (
  store: ReadableStore<unknown>,
  version: number,
  snapshot: unknown,
  selector: Selector | undefined
): Shown => {
  if (snapshot instanceof PendingRead) {
    return { kind: "pending", read: snapshot, selector, store, version };
  }
  try {
    const value = selector === undefined ? snapshot : selector(snapshot);
    return { kind: "value", selector, snapshot, store, value, version };
  } catch (error) {
    return { error, kind: "error", selector, snapshot, store, version };
  }
};

/** Reads the target now. Selector errors become error cells, so they reach error boundaries during render. */
export const evaluate = (
  target: Target,
  selector: Selector | undefined
): Shown => {
  const store = storeOf(target);
  const version = store.version();
  let snapshot: unknown;
  try {
    snapshot = readTarget(target);
  } catch (error) {
    return { error, kind: "error", selector, snapshot: unread, store, version };
  }
  return select(store, version, snapshot, selector);
};

/** Re-selects the snapshot `shown` already holds with a new selector (no new read, so no tearing). */
export const rebase = (
  shown: Shown,
  target: Target,
  selector: Selector | undefined
): Shown => {
  if (shown.kind === "pending") {
    return shown;
  }
  if (shown.snapshot === unread) {
    return evaluate(target, selector);
  }
  return select(shown.store, shown.version, shown.snapshot, selector);
};

import type { ReadableStore } from "@usespice/core";

import { PendingRead } from "@/binding/pending-read";
import { readTarget, storeOf } from "@/binding/source";
import type { Target } from "@/binding/source";
import { brandedSymbol } from "@/brand";

// Selectors and equalities are erased here; the public hooks keep them typed through their overloads.
export type Selector = (value: unknown) => unknown;
export type Equality = (a: unknown, b: unknown) => boolean;

// Stands in for a snapshot a cell does not have: reading it threw, or the binding let it go.
const unread: unique symbol = Symbol(brandedSymbol("binding.unread"));

interface ShownBase {
  readonly version: number;
  readonly selector: Selector | undefined;
}

/**
 * What one render shows: what `selector` made of the snapshot at `version`. It does not hold that snapshot, because
 * React keeps the last two renders of a component alive for as long as it stays mounted.
 */
export type Shown =
  | (ShownBase & { readonly kind: "value"; readonly value: unknown })
  | (ShownBase & { readonly kind: "error"; readonly error: unknown })
  | (ShownBase & { readonly kind: "pending" });

/**
 * A binding's React state: the newest delivered snapshot that reads as `shown`. Only commits and deliveries change
 * one. A render never does, since React may throw that render away.
 */
export interface Cell {
  readonly store: ReadableStore<unknown>;
  version: number;
  snapshot: unknown;
  shown: Shown;
}

const select = (
  version: number,
  snapshot: unknown,
  selector: Selector | undefined
): Shown => {
  if (snapshot instanceof PendingRead) {
    return { kind: "pending", selector, version };
  }
  try {
    const value = selector === undefined ? snapshot : selector(snapshot);
    return { kind: "value", selector, value, version };
  } catch (error) {
    return { error, kind: "error", selector, version };
  }
};

/** Reads the target now. Selector errors become error cells, so they reach error boundaries during render. */
export const evaluate = (
  target: Target,
  selector: Selector | undefined
): Cell => {
  const store = storeOf(target);
  const version = store.version();
  let snapshot: unknown;
  try {
    snapshot = readTarget(target);
  } catch (error) {
    const shown: Shown = { error, kind: "error", selector, version };
    return { shown, snapshot: unread, store, version };
  }
  const shown = select(version, snapshot, selector);
  return { shown, snapshot, store, version };
};

/** `next` with the value `base` already shows when both are equal, so its identity is kept. Null when they differ. */
export const keepEqual = (
  base: Shown,
  next: Shown,
  equals: Equality | undefined
): Shown | null => {
  switch (next.kind) {
    case "pending": {
      return base.kind === "pending" ? next : null;
    }
    case "error": {
      return base.kind === "error" && Object.is(base.error, next.error)
        ? next
        : null;
    }
    default: {
      if (
        base.kind !== "value" ||
        !(equals ?? Object.is)(base.value, next.value)
      ) {
        return null;
      }
      return Object.is(base.value, next.value)
        ? next
        : { ...next, value: base.value };
    }
  }
};

/** The cell a render reads: the one in React state, or a fresh read when that one cannot answer. */
export const cellFor = (
  state: Cell,
  target: Target,
  selector: Selector | undefined
): Cell =>
  state.store !== storeOf(target) ||
  (state.snapshot === unread && state.shown.selector !== selector)
    ? evaluate(target, selector)
    : state;

/** What `selector` shows of a cell. It selects from the snapshot the cell holds (no new read, so no tearing). */
export const show = (
  cell: Cell,
  selector: Selector | undefined,
  equals: Equality | undefined
): Shown => {
  if (cell.shown.selector === selector) {
    return cell.shown;
  }
  const next = select(cell.version, cell.snapshot, selector);
  return keepEqual(cell.shown, next, equals) ?? next;
};

/** Moves a cell on to a newer delivery that shows the same, which lets its older snapshot go. False if it differs. */
export const advance = (
  cell: Cell,
  next: Cell,
  equals: Equality | undefined
): boolean => {
  // Another first load suspends on its own promise, so it needs a render.
  if (next.shown.kind === "pending" && next.snapshot !== cell.snapshot) {
    return false;
  }
  const shown = keepEqual(cell.shown, next.shown, equals);
  if (shown === null) {
    return false;
  }
  cell.version = next.version;
  cell.snapshot = next.snapshot;
  cell.shown = shown;
  return true;
};

/** Lets the snapshot of a cell React no longer renders go. */
export const release = (cell: Cell): void => {
  cell.snapshot = unread;
};

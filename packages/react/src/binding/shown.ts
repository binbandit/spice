import type { ReadableStore } from "@usespice/core";

import { PendingRead } from "@/binding/pending-read";
import { readTarget, storeOf } from "@/binding/source";
import type { Target } from "@/binding/source";
import { brandedSymbol } from "@/brand";

// Selectors and equalities are erased here; the public hooks keep them typed through their overloads.
export type Selector = (value: unknown) => unknown;
export type Equality = (a: unknown, b: unknown) => boolean;

const unread: unique symbol = Symbol(brandedSymbol("binding.unread"));

type Result =
  | { readonly kind: "value"; readonly value: unknown }
  | { readonly kind: "error"; readonly error: unknown }
  | { readonly kind: "pending" };

/**
 * What a render shows: what `selector` made of a snapshot. Two selections look the same when they share their
 * `result`. It does not hold the snapshot, because React keeps the last two renders of a component alive for as long
 * as it stays mounted.
 */
export interface Shown {
  readonly selector: Selector | undefined;
  readonly result: Result;
  /** Set when `result` holds an older value that this equality called equal to what the selector returned. */
  readonly keptBy: Equality | undefined;
}

/**
 * A binding's React state: the newest snapshot that reads as `shown`. Only commits and deliveries change a cell. A
 * render never does, since React may throw that render away.
 */
export interface Cell {
  /** Null once the cell is released. */
  store: ReadableStore<unknown> | null;
  version: number;
  /** `unread` when reading the store threw. */
  snapshot: unknown;
  shown: Shown;
}

const resultOf = (
  snapshot: unknown,
  selector: Selector | undefined
): Result => {
  if (snapshot instanceof PendingRead) {
    return { kind: "pending" };
  }
  try {
    const value = selector === undefined ? snapshot : selector(snapshot);
    return { kind: "value", value };
  } catch (error) {
    return { error, kind: "error" };
  }
};

const sameResult = (a: Result, b: Result, equals: Equality = Object.is) => {
  if (a.kind === "value" && b.kind === "value") {
    return equals(a.value, b.value);
  }
  if (a.kind === "error" && b.kind === "error") {
    return Object.is(a.error, b.error);
  }
  return a.kind === b.kind;
};

/** Shows `result`, or the result `base` already shows when the two are equal. */
const shownFor = (
  result: Result,
  selector: Selector | undefined,
  equals?: Equality,
  base?: Shown
): Shown => {
  if (base === undefined || !sameResult(base.result, result, equals)) {
    return { keptBy: undefined, result, selector };
  }
  const keptBy = sameResult(base.result, result) ? undefined : equals;
  return { keptBy, result: base.result, selector };
};

/** Reads the target now. Errors become part of what is shown, so they reach error boundaries during render. */
export const evaluate = (
  target: Target,
  selector: Selector | undefined,
  equals?: Equality,
  base?: Shown
): Cell => {
  const store = storeOf(target);
  const version = store.version();
  let snapshot: unknown = unread;
  let result: Result;
  try {
    snapshot = readTarget(target);
    result = resultOf(snapshot, selector);
  } catch (error) {
    result = { error, kind: "error" };
  }
  const shown = shownFor(result, selector, equals, base);
  return { shown, snapshot, store, version };
};

/** What `selector` shows of a cell. It selects from the snapshot at hand (no new read, so no tearing). */
export const show = (
  { shown, snapshot }: Cell,
  selector: Selector | undefined,
  equals: Equality | undefined,
  base = shown
): Shown =>
  snapshot === unread ||
  (shown.selector === selector &&
    (shown.keptBy === undefined || shown.keptBy === equals))
    ? shown
    : shownFor(resultOf(snapshot, selector), selector, equals, base);

/** Moves a cell on to what `next` holds. */
export const moveOn = (cell: Cell, next: Cell): void => {
  cell.store = next.store;
  cell.version = next.version;
  cell.snapshot = next.snapshot;
  cell.shown = next.shown;
};

/** Lets go of what a cell holds. Should React still render it, that render reads the store again. */
export const release = (cell: Cell): void => {
  cell.store = null;
  cell.snapshot = unread;
};

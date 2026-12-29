import type { ReadableStore } from "@usespice/core";

import { fanOutFor } from "@/binding/fan-out";
import { PendingRead } from "@/binding/pending-read";
import { readTarget, storeOf } from "@/binding/source";
import type { Target } from "@/binding/source";
import { brandedSymbol } from "@/brand";

// Selectors and equalities are erased here; the public hooks keep them typed through their overloads.
export type Selector = (value: unknown) => unknown;
export type Equality = (a: unknown, b: unknown) => boolean;

// Stands in for a snapshot that is not there: reading it threw, or no render needs it any more.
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

/** One read of a store: its snapshot at `version`, and what a selector shows of it. */
export interface Reading {
  readonly store: ReadableStore<unknown>;
  readonly version: number;
  readonly snapshot: unknown;
  readonly shown: Shown;
}

/**
 * A binding's React state: a selection and the newest reading that shows it. Only commits and deliveries change a cell.
 * A render never does, since React may throw that render away.
 */
export interface Cell {
  now: Reading;
  /** A newer transition that shows the same. React may not have committed it for every reader yet. */
  ahead: Reading | null;
}

const failed = (
  error: unknown,
  selector: Selector | undefined,
  base: Shown | undefined
): Shown => {
  const kept =
    base?.result.kind === "error" && Object.is(base.result.error, error);
  const result = kept ? base.result : { error, kind: "error" as const };
  return { keptBy: undefined, result, selector };
};

/** What `selector` shows of a snapshot. It shares the result of `base` when that is equal. */
const select = (
  snapshot: unknown,
  selector: Selector | undefined,
  equals?: Equality,
  base?: Shown
): Shown => {
  const before = base?.result;
  if (snapshot instanceof PendingRead) {
    const result =
      before?.kind === "pending" ? before : { kind: "pending" as const };
    return { keptBy: undefined, result, selector };
  }
  let value: unknown;
  try {
    value = selector === undefined ? snapshot : selector(snapshot);
  } catch (error) {
    return failed(error, selector, base);
  }
  if (
    base === undefined ||
    before?.kind !== "value" ||
    !(equals ?? Object.is)(before.value, value)
  ) {
    return { keptBy: undefined, result: { kind: "value", value }, selector };
  }
  const keptBy = Object.is(before.value, value) ? undefined : equals;
  return base.selector === selector && base.keptBy === keptBy
    ? base
    : { keptBy, result: before, selector };
};

/** Reads the target now. Errors become part of the reading, so they reach error boundaries during render. */
export const evaluate = (
  target: Target,
  selector: Selector | undefined,
  equals?: Equality,
  base?: Shown
): Reading => {
  const store = storeOf(target);
  const version = store.version();
  let snapshot: unknown;
  try {
    snapshot = readTarget(target);
  } catch (error) {
    const shown = failed(error, selector, base);
    return { shown, snapshot: unread, store, version };
  }
  const shown = select(snapshot, selector, equals, base);
  return { shown, snapshot, store, version };
};

/** What `selector` shows of a reading. It selects from the snapshot at hand (no new read, so no tearing). */
export const show = (
  { shown, snapshot }: Reading,
  selector: Selector | undefined,
  equals: Equality | undefined,
  base = shown
): Shown =>
  shown.selector === selector &&
  (shown.keptBy === undefined || shown.keptBy === equals)
    ? shown
    : select(snapshot, selector, equals, base);

/** The cell a render reads: React's state, or a fresh one for another store or a missing snapshot. */
export const cellFor = (
  state: Cell,
  target: Target,
  selector: Selector | undefined
): Cell =>
  state.now.store === storeOf(target) && state.now.snapshot !== unread
    ? state
    : { ahead: null, now: evaluate(target, selector) };

/** The newest reading a render may show, which leaves out a transition that other readers may still wait for. */
export const visible = ({ ahead, now }: Cell): Reading =>
  ahead !== null && fanOutFor(now.store).isPast(now.version) ? ahead : now;

/** Lets a cell's snapshots go. Should a render still get this cell, it reads the store again. */
export const release = (cell: Cell): void => {
  cell.now = { ...cell.now, snapshot: unread };
  cell.ahead = null;
};

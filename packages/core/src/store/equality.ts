import { isPlainObject } from "@/store/guards";

/** Array items, Map entries, Set members and object keys a walk compares before it starts remembering pairs. */
const UNTRACKED_ENTRIES = 50_000;
/** How deep a walk recurses before it leaves a pair for later. */
const MAX_DEPTH = 64;
/** A Set holds no pairs to recurse into, and one this small costs less to compare again than to remember. */
const SMALL_SET = 16;

/**
 * One comparison. Two values are equal when every pair reachable from them matches, so pairs may be compared in any
 * order, and more than once. Ordinary data therefore allocates nothing per pair: only a walk that turns out deep
 * (as every cycle does) or long starts remembering pairs, and from then on it compares each at most once more.
 */
interface Walk {
  /** What is left to compare: the two values, then any pair that was too deep to recurse into. */
  readonly pending: (readonly [a: unknown, b: unknown])[];
  /** The pairs compared since the walk started remembering them, or null before that. */
  seen: Map<object, Set<object>> | null;
  entriesLeft: number;
}

/** Counts a pair about to be compared; true when it needs no comparing here: it already was, or is now pending. */
const skips = (
  walk: Walk,
  a: object,
  b: object,
  entries: number,
  depth: number
): boolean => {
  walk.entriesLeft -= entries;
  if (depth === MAX_DEPTH || walk.entriesLeft < 0) {
    walk.seen ??= new Map();
  }
  if (depth === MAX_DEPTH) {
    walk.pending.push([a, b]);
    return true;
  }
  if (walk.seen === null) {
    return false;
  }
  const partners = walk.seen.get(a);
  if (partners === undefined) {
    walk.seen.set(a, new Set([b]));
    return false;
  }
  if (partners.has(b)) {
    return true;
  }
  partners.add(b);
  return false;
};

const arraysEqual = (
  a: readonly unknown[],
  b: readonly unknown[],
  walk: Walk,
  depth: number
): boolean => {
  if (a.length !== b.length) {
    return false;
  }
  if (skips(walk, a, b, a.length, depth)) {
    return true;
  }
  for (let index = 0; index < a.length; index += 1) {
    if (!equal(a[index], b[index], walk, depth + 1)) {
      return false;
    }
  }
  return true;
};

const mapsEqual = (
  a: ReadonlyMap<unknown, unknown>,
  b: ReadonlyMap<unknown, unknown>,
  walk: Walk,
  depth: number
): boolean => {
  if (a.size !== b.size) {
    return false;
  }
  if (skips(walk, a, b, a.size, depth)) {
    return true;
  }
  for (const [key, value] of a) {
    if (!(b.has(key) && equal(value, b.get(key), walk, depth + 1))) {
      return false;
    }
  }
  return true;
};

const setsEqual = (
  a: ReadonlySet<unknown>,
  b: ReadonlySet<unknown>,
  walk: Walk,
  depth: number
): boolean => {
  if (a.size !== b.size) {
    return false;
  }
  if (a.size > SMALL_SET && skips(walk, a, b, a.size, depth)) {
    return true;
  }
  for (const member of a) {
    if (!b.has(member)) {
      return false;
    }
  }
  return true;
};

const objectsEqual = (
  a: Record<PropertyKey, unknown>,
  b: Record<PropertyKey, unknown>,
  walk: Walk,
  depth: number
): boolean => {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) {
    return false;
  }
  if (skips(walk, a, b, keys.length, depth)) {
    return true;
  }
  for (const key of keys) {
    if (!(Object.hasOwn(b, key) && equal(a[key], b[key], walk, depth + 1))) {
      return false;
    }
  }
  return true;
};

const equal = (a: unknown, b: unknown, walk: Walk, depth: number): boolean => {
  if (Object.is(a, b)) {
    return true;
  }
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) && Array.isArray(b) && arraysEqual(a, b, walk, depth)
    );
  }
  if (a instanceof Map || b instanceof Map) {
    return a instanceof Map && b instanceof Map && mapsEqual(a, b, walk, depth);
  }
  if (a instanceof Set || b instanceof Set) {
    return a instanceof Set && b instanceof Set && setsEqual(a, b, walk, depth);
  }
  return (
    isPlainObject(a) && isPlainObject(b) && objectsEqual(a, b, walk, depth)
  );
};

/**
 * Structural equality for selectors and derived stores: `Object.is` leaves; arrays and plain objects by content;
 * Map values by content with keys by identity; Set members by identity; any other object by identity. Safe on
 * cycles and at any depth.
 */
export const contentEquals = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  const walk: Walk = {
    entriesLeft: UNTRACKED_ENTRIES,
    pending: [[a, b]],
    seen: null,
  };
  for (
    let pair = walk.pending.pop();
    pair !== undefined;
    pair = walk.pending.pop()
  ) {
    if (!equal(pair[0], pair[1], walk, 0)) {
      return false;
    }
  }
  return true;
};

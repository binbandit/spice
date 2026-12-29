import { isPlainObject } from "@/store/guards";

/** Array items, Map entries, Set members and object keys a walk compares before it starts remembering pairs. */
const UNTRACKED_ENTRIES = 1024;
/** How deep a walk recurses before it leaves a pair for later. */
const MAX_DEPTH = 64;

/**
 * One comparison. Two values are equal when every pair reachable from them matches, so pairs may be compared in any
 * order, and more than once. A small value allocates nothing per pair; a larger or deeper one remembers its pairs from
 * some point on and compares each at most once more, however many paths or cycles lead back to it.
 */
interface Walk {
  /** What is left to compare: the two values, then any pair that was too deep to recurse into. */
  readonly pending: (readonly [a: object, b: object])[];
  /** Each remembered object with its partner; nearly always it only ever has one. */
  readonly partners: Map<object, object>;
  /** The further partners of those that have more. */
  readonly others: Map<object, Set<object>>;
  untracked: number;
}

/** Remembers a pair; false when it was remembered already. */
const remember = (walk: Walk, a: object, b: object): boolean => {
  const partner = walk.partners.get(a);
  if (partner === undefined) {
    walk.partners.set(a, b);
    return true;
  }
  if (partner === b) {
    return false;
  }
  const others = walk.others.get(a);
  if (others === undefined) {
    walk.others.set(a, new Set([b]));
    return true;
  }
  if (others.has(b)) {
    return false;
  }
  others.add(b);
  return true;
};

/**
 * True when a pair needs no comparing here: it already was, or it is pending. Asked before a pair is looked into, so
 * coming back to a large one costs nothing.
 */
const skips = (walk: Walk, a: object, b: object, depth: number): boolean => {
  if (depth === MAX_DEPTH) {
    // The way back up can lead here again, so from now on the walk remembers.
    walk.untracked = 0;
    if (remember(walk, a, b)) {
      walk.pending.push([a, b]);
    }
    return true;
  }
  // At depth 0 it comes from `pending`, where it was remembered already.
  return walk.untracked <= 0 && depth > 0 && !remember(walk, a, b);
};

/** Counts the entries of a pair before they are compared. The pair that uses up the rest is remembered first. */
const count = (walk: Walk, a: object, b: object, entries: number): void => {
  if (walk.untracked > 0) {
    walk.untracked -= entries;
    if (walk.untracked <= 0) {
      remember(walk, a, b);
    }
  }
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
  if (skips(walk, a, b, depth)) {
    return true;
  }
  count(walk, a, b, a.length);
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
  if (skips(walk, a, b, depth)) {
    return true;
  }
  count(walk, a, b, a.size);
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
  if (skips(walk, a, b, depth)) {
    return true;
  }
  count(walk, a, b, a.size);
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
  if (skips(walk, a, b, depth)) {
    return true;
  }
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) {
    return false;
  }
  count(walk, a, b, keys.length);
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
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return false;
  }
  const walk: Walk = {
    others: new Map(),
    partners: new Map(),
    pending: [[a, b]],
    untracked: UNTRACKED_ENTRIES,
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

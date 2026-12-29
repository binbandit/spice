import { isPlainObject } from "@/store/guards";

/** How many pairs a walk compares at most before it starts remembering them. */
const MAX_UNTRACKED = 50_000;
/** How deep a walk recurses before it leaves a pair for later. */
const MAX_DEPTH = 64;
/** A Set holds no pairs to recurse into, and one this small costs less to compare again than to remember. */
const SMALL_SET = 16;

/**
 * One comparison. Two values are equal when every pair reachable from them matches, so pairs may be compared in any
 * order, and more than once. Ordinary data meets each pair once, so nothing is remembered until a pair turns up
 * again (shared data and cycles do that), or the walk gets deep or long.
 */
interface Walk {
  /** What is left to compare: the two values, then any pair that was too deep to recurse into. */
  readonly pending: (readonly [a: object, b: object])[];
  /** The pairs compared since the walk started remembering them, or null before that. */
  seen: Map<object, Set<object>> | null;
  /** How many pairs were compared before that. */
  compared: number;
  /** One of those pairs, to notice when it comes round again. */
  sampleA: object | null;
  sampleB: object | null;
  /** The count at which the next pair becomes the sample; it doubles each time. */
  nextSample: number;
}

/** Whether to remember pairs from this one on. */
const startsTracking = (
  walk: Walk,
  a: object,
  b: object,
  depth: number
): boolean => {
  if (a === walk.sampleA && b === walk.sampleB) {
    return true;
  }
  walk.compared += 1;
  if (walk.compared === walk.nextSample) {
    walk.nextSample *= 2;
    walk.sampleA = a;
    walk.sampleB = b;
  }
  return depth === MAX_DEPTH || walk.compared > MAX_UNTRACKED;
};

/**
 * True when a pair needs no comparing here: it already was, or it is pending. Asked before a pair is looked into, so
 * coming back to a large one costs nothing.
 */
const skips = (walk: Walk, a: object, b: object, depth: number): boolean => {
  if (walk.seen === null) {
    if (!startsTracking(walk, a, b, depth)) {
      return false;
    }
    walk.seen = new Map();
  } else if (depth === 0) {
    // Taken from `pending`, where it was remembered already.
    return false;
  }
  const partners = walk.seen.get(a);
  if (partners?.has(b)) {
    return true;
  }
  if (partners === undefined) {
    walk.seen.set(a, new Set([b]));
  } else {
    partners.add(b);
  }
  if (depth === MAX_DEPTH) {
    walk.pending.push([a, b]);
    return true;
  }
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
  if (skips(walk, a, b, depth)) {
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
  if (skips(walk, a, b, depth)) {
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
  if (a.size > SMALL_SET && skips(walk, a, b, depth)) {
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
  if (skips(walk, a, b, depth)) {
    return true;
  }
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) {
    return false;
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
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return false;
  }
  const walk: Walk = {
    compared: 0,
    nextSample: 1,
    pending: [[a, b]],
    sampleA: null,
    sampleB: null,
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

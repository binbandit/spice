import { isPlainObject } from "@/store/guards";

/** How deep a walk recurses before it leaves a pair for later. */
const MAX_DEPTH = 64;

/**
 * One comparison. Two values are equal when every pair reachable from them matches, so pairs may be compared in any
 * order, and each is compared once, however many paths or cycles lead to it.
 */
interface Walk {
  /** Pairs that were too deep to recurse into. */
  readonly pending: (readonly [a: object, b: object])[];
  readonly seen: Map<object, Set<object>>;
}

/** Records that `a` is being compared with `b`; true when it already was. */
const revisits = ({ seen }: Walk, a: object, b: object): boolean => {
  const partners = seen.get(a);
  if (partners === undefined) {
    seen.set(a, new Set([b]));
    return false;
  }
  if (partners.has(b)) {
    return true;
  }
  partners.add(b);
  return false;
};

/** Defer only the descent. A difference in kind or size already settles the comparison. */
const defer = (walk: Walk, a: object, b: object, depth: number): boolean => {
  if (depth < MAX_DEPTH) {
    return false;
  }
  walk.pending.push([a, b]);
  return true;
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
  if (defer(walk, a, b, depth)) {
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
  if (defer(walk, a, b, depth)) {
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
  b: ReadonlySet<unknown>
): boolean => {
  if (a.size !== b.size) {
    return false;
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
  if (defer(walk, a, b, depth)) {
    return true;
  }
  for (const key of keys) {
    if (!(Object.hasOwn(b, key) && equal(a[key], b[key], walk, depth + 1))) {
      return false;
    }
  }
  return true;
};

const contentsEqual = (
  a: object,
  b: object,
  walk: Walk,
  depth: number
): boolean => {
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) && Array.isArray(b) && arraysEqual(a, b, walk, depth)
    );
  }
  if (a instanceof Map || b instanceof Map) {
    return a instanceof Map && b instanceof Map && mapsEqual(a, b, walk, depth);
  }
  if (a instanceof Set || b instanceof Set) {
    return a instanceof Set && b instanceof Set && setsEqual(a, b);
  }
  return (
    isPlainObject(a) && isPlainObject(b) && objectsEqual(a, b, walk, depth)
  );
};

/** False when `a` and `b` differ. A pair met before, or left for later as too deep, counts as equal here. */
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
  if (revisits(walk, a, b)) {
    return true;
  }
  return contentsEqual(a, b, walk, depth);
};

/**
 * Structural equality for selectors and derived stores: `Object.is` leaves; arrays and plain objects by content;
 * Map values by content with keys by identity; Set members by identity; any other object by identity. Safe on
 * cycles and at any depth.
 */
export const contentEquals = (a: unknown, b: unknown): boolean => {
  // An unchanged selection allocates nothing.
  if (Object.is(a, b)) {
    return true;
  }
  const walk: Walk = { pending: [], seen: new Map() };
  if (!equal(a, b, walk, 0)) {
    return false;
  }
  for (
    let pair = walk.pending.pop();
    pair !== undefined;
    pair = walk.pending.pop()
  ) {
    if (!contentsEqual(pair[0], pair[1], walk, 0)) {
      return false;
    }
  }
  return true;
};

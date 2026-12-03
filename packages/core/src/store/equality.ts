type Seen = Map<object, Set<object>>;

const isPlainObject = (
  value: object
): value is Record<PropertyKey, unknown> => {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

/** Records that `a` is being compared with `b`; true when it already was (a cycle: assume equal). */
const revisits = (seen: Seen, a: object, b: object): boolean => {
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

const arraysEqual = (
  a: readonly unknown[],
  b: readonly unknown[],
  seen: Seen
): boolean =>
  a.length === b.length &&
  (revisits(seen, a, b) ||
    a.every((item, index) => equal(item, b[index], seen)));

const mapsEqual = (
  a: ReadonlyMap<unknown, unknown>,
  b: ReadonlyMap<unknown, unknown>,
  seen: Seen
): boolean => {
  if (a.size !== b.size) {
    return false;
  }
  if (revisits(seen, a, b)) {
    return true;
  }
  for (const [key, value] of a) {
    if (!(b.has(key) && equal(value, b.get(key), seen))) {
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
  seen: Seen
): boolean => {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    (revisits(seen, a, b) ||
      keys.every((key) => Object.hasOwn(b, key) && equal(a[key], b[key], seen)))
  );
};

const equal = (a: unknown, b: unknown, seen: Seen): boolean => {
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
    return Array.isArray(a) && Array.isArray(b) && arraysEqual(a, b, seen);
  }
  if (a instanceof Map || b instanceof Map) {
    return a instanceof Map && b instanceof Map && mapsEqual(a, b, seen);
  }
  if (a instanceof Set || b instanceof Set) {
    return a instanceof Set && b instanceof Set && setsEqual(a, b);
  }
  return isPlainObject(a) && isPlainObject(b) && objectsEqual(a, b, seen);
};

/**
 * Structural equality for selectors and derived stores: `Object.is` leaves; arrays and plain objects by content;
 * Map values by content with keys by identity; Set members by identity; any other object by identity. Cycle-safe.
 */
export const contentEquals = (a: unknown, b: unknown): boolean =>
  Object.is(a, b) ||
  (typeof a === "object" && typeof b === "object" && equal(a, b, new Map()));

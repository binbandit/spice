import type { HoldableStore, ReadableStore, Store } from "@/store/types";

export const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null;

/** An object literal or a null-prototype record: what equality and registry walks look into. */
export const isPlainObject = (
  value: object
): value is Record<PropertyKey, unknown> => {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

/** Has the readable store surface; stores from anywhere qualify, not just Spice-built ones. */
export const isReadableStore = (
  value: unknown
): value is ReadableStore<unknown> =>
  isObject(value) &&
  "get" in value &&
  typeof value.get === "function" &&
  "version" in value &&
  typeof value.version === "function" &&
  "subscribe" in value &&
  typeof value.subscribe === "function" &&
  "subscribeCommits" in value &&
  typeof value.subscribeCommits === "function";

export const isHoldableStore = <T>(
  store: ReadableStore<T>
): store is HoldableStore<T> =>
  "holdCommits" in store &&
  typeof store.holdCommits === "function" &&
  "observeWork" in store &&
  typeof store.observeWork === "function";

export const isWritableStore = <T>(
  store: ReadableStore<T>
): store is Store<T> =>
  "set" in store &&
  typeof store.set === "function" &&
  "update" in store &&
  typeof store.update === "function";

/** A bound `dispose`, when the value has one. */
export const disposerOf = (value: unknown): (() => void) | null => {
  if (
    isObject(value) &&
    "dispose" in value &&
    typeof value.dispose === "function"
  ) {
    const { dispose } = value;
    return () => {
      dispose.call(value);
    };
  }
  return null;
};

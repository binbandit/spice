import type { HoldableStore, ReadableStore, Store } from "@/store/types";

export const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null;

export const isStoreLike = (value: unknown): value is ReadableStore<unknown> =>
  isObject(value) &&
  "get" in value &&
  typeof value.get === "function" &&
  "version" in value &&
  "subscribe" in value &&
  "subscribeCommits" in value;

export const isHoldable = <T>(
  store: ReadableStore<T>
): store is HoldableStore<T> =>
  "holdCommits" in store && "observeWork" in store;

export const isWritable = <T>(store: ReadableStore<T>): store is Store<T> =>
  "set" in store && "update" in store;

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

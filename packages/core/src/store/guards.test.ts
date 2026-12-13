import { expect, test } from "bun:test";

import {
  isHoldableStore,
  isReadableStore,
  isWritableStore,
} from "@/store/guards";
import { createStore } from "@/store/store";

const noop = () => () => undefined;

test("store guards require every method on the surface to be callable", () => {
  const real = createStore(1);
  expect(isReadableStore(real)).toBe(true);
  expect(isHoldableStore(real)).toBe(true);
  expect(isWritableStore(real)).toBe(true);

  const readable = {
    get: () => 1,
    name: "fake",
    subscribe: noop,
    subscribeCommits: noop,
    version: () => 0,
  };
  expect(isReadableStore(readable)).toBe(true);
  expect(isReadableStore({ ...readable, version: 0 })).toBe(false);
  expect(isReadableStore({ ...readable, subscribe: null })).toBe(false);
  expect(isReadableStore({ ...readable, subscribeCommits: true })).toBe(false);

  const badObserve = { ...readable, holdCommits: noop, observeWork: "nope" };
  const badHold = { ...readable, holdCommits: 1, observeWork: noop };
  const badUpdate = { ...readable, set: () => {}, update: null };
  const badSet = { ...readable, set: 1, update: () => {} };
  expect(isHoldableStore(badObserve)).toBe(false);
  expect(isHoldableStore(badHold)).toBe(false);
  expect(isWritableStore(badUpdate)).toBe(false);
  expect(isWritableStore(badSet)).toBe(false);
});

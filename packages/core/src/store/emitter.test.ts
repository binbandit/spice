// Listener isolation (review I1, I2): one failing listener, or a derived read failing during a poke, must not keep
// the commit from the listeners after it.
import { expect, test } from "bun:test";

import { createDerivedStore } from "@/store/derived";
import { createStore } from "@/store/store";

test("a throwing listener does not starve the listeners after it, and its error still surfaces", () => {
  const store = createStore(0);
  const heard: string[] = [];
  store.subscribe(() => {
    throw new Error("boom");
  });
  store.subscribe(() => heard.push("second"));
  store.subscribeCommits(() => heard.push("commit"));
  expect(() => store.set(1)).toThrow("boom");
  expect(heard).toEqual(["second", "commit"]);
});

test("a derived read that throws during a poke does not starve later commit listeners", () => {
  const source = createStore(1);
  const fragile = createDerivedStore({
    name: "fragile",
    read: (get) => {
      if (get(source) === 2) {
        throw new Error("bad value");
      }
      return get(source);
    },
  });
  fragile.subscribe(() => {});
  const heard: number[] = [];
  source.subscribeCommits(() => heard.push(source.get()));
  expect(() => source.set(2)).toThrow("bad value");
  expect(heard).toEqual([2]);
});

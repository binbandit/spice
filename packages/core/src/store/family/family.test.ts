// Families beyond the suite: keep misuse and old snapshots after a collect (review B5, B6).
import { expect, test } from "bun:test";

import { memberOf, storeFamily } from "@/store/family/family";
import { createStore } from "@/store/store";

test("keep that collects synchronously inside memberOf is rejected", () => {
  const parent = createStore(
    storeFamily<string, unknown>({
      create: () => createStore(1),
      keep: (_context, collect) => {
        collect();
      },
    }),
    { name: "eager" }
  );
  expect(() => memberOf(parent, "a")).toThrow("keep must not collect");
  expect(parent.get().has("a")).toBe(false);
});

test("an old membership snapshot's size agrees with its keys after a collect", () => {
  const collectors = new Map<string, () => void>();
  const parent = createStore(
    storeFamily<string, unknown>({
      create: () => createStore(0),
      keep: ({ text }, collect) => {
        collectors.set(text, collect);
      },
    }),
    { name: "fam" }
  );
  memberOf(parent, "a");
  memberOf(parent, "b");
  const snapshot = parent.get();
  memberOf(parent, "c");
  collectors.get("a")?.();
  expect([snapshot.size, snapshot.keys()]).toEqual([1, ["b"]]);
  expect([parent.get().size, parent.get().keys()]).toEqual([2, ["b", "c"]]);
});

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

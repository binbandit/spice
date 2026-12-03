// Derived stores beyond the suite: failing first computes, push-mode entry, measures, devtools release (review B2,
// B3, B4, I3, I4).
import { afterEach, expect, test } from "bun:test";

import { createStores, declareStore } from "@/registry/declare";
import { createDerivedStore } from "@/store/derived";
import { DerivedCycleError } from "@/store/derived-cycle-error";
import { createStore } from "@/store/store";
import type { ReadableStore } from "@/store/types";

afterEach(() => {
  Reflect.deleteProperty(globalThis, "__DUNE_DEVTOOLS_HOOK__");
});

test("a subscribe that throws leaves no listener behind", () => {
  const source = createStore(0);
  const derived = createDerivedStore({
    name: "d",
    read: (get) => {
      if (get(source) === 0) {
        throw new Error("not yet");
      }
      return get(source);
    },
  });
  let phantom = 0;
  expect(() =>
    derived.subscribe(() => {
      phantom += 1;
    })
  ).toThrow("not yet");
  source.set(1);
  derived.subscribe(() => {});
  source.set(2);
  expect(phantom).toBe(0);
});

test("a push-mode derived store does not publish when its value did not change", () => {
  const source = createStore(1);
  const parity = createDerivedStore({
    name: "parity",
    read: (get) => get(source) % 2,
  });
  expect(parity.get()).toBe(1);
  source.set(2);
  const versions: number[] = [];
  parity.subscribeCommits((commit) => versions.push(commit.version));
  source.set(4);
  expect(versions).toEqual([]);
});

test("derived stores built by a registry report publish measures", () => {
  const source = createStore(1);
  const declaration = declareStore({
    create: ({ name }) =>
      createDerivedStore({ name, read: (get) => get(source) * 2 }),
    dependencies: [],
    name: "doubled",
  });
  const published: string[] = [];
  const registry = createStores(
    [declaration],
    {},
    {
      measures: {
        now: () => 0,
        record: (entry) => {
          if (entry.detail.kind === "publish") {
            published.push(entry.detail.store);
          }
        },
      },
    }
  );
  registry.get(declaration).subscribe(() => {});
  source.set(2);
  expect(published).toEqual(["doubled"]);
});

test("disposing a derived store releases its devtools registration, once", () => {
  const released: string[] = [];
  Object.assign(globalThis, {
    __DUNE_DEVTOOLS_HOOK__: {
      register: (target: { readonly kind: string }) => () =>
        released.push(target.kind),
      version: 1,
    },
  });
  const derived = createDerivedStore({ name: "d", read: () => 1 });
  derived.dispose();
  derived.dispose();
  expect(released).toEqual(["derived-store"]);
});

test("a derived cycle fails with an error naming the cycle instead of overflowing the stack", () => {
  const holder: { a: ReadableStore<number> | null } = { a: null };
  const b = createDerivedStore({
    name: "b",
    read: (get) => (holder.a === null ? 0 : get(holder.a)) + 1,
  });
  const a = createDerivedStore({ name: "a", read: (get) => get(b) + 1 });
  holder.a = a;
  expect(() => a.get()).toThrow(new DerivedCycleError(["a", "b", "a"]));
  holder.a = null;
  expect(a.get()).toBe(2);
});

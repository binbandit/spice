// Measures: the devtools timing sink createStores attaches to every store.
import { expect, test } from "bun:test";

import type { MeasureDetail, Measures } from "@/impl/types";
import { impl } from "@/support/harness";

const { createStore, createStores, declareStore } = impl.core;

test("inactive measures skip the clock and recording while listeners still run", () => {
  const calls: string[] = [];
  const measures = {
    active: false,
    now: () => calls.push("now"),
    record: () => calls.push("record"),
  };
  const declaration = declareStore({
    create: ({ name }) => createStore(0, { name }),
    dependencies: [],
    name: "toggle",
  });
  const store = createStores([declaration], {}, { measures }).get(declaration);
  store.subscribe(() => calls.push("listener"));
  store.set(1);
  expect(calls).toEqual(["listener"]);
  measures.active = true;
  store.set(2);
  expect(calls).toEqual(["listener", "now", "listener", "now", "record"]);
});

test("createStores attaches measures to the stores it builds: each publish records store, commit, version and listeners", () => {
  const details: MeasureDetail[] = [];
  const measures: Measures = {
    now: () => 0,
    record: (entry) => details.push(entry.detail),
  };
  const declaration = declareStore({
    create: ({ name }) => ({ value: createStore(0, { name }) }),
    dependencies: [],
    name: "measured",
  });
  const store = createStores([declaration], {}, { measures }).get(
    declaration
  ).value;
  store.subscribe(() => {});
  store.set(1);
  expect(details).toEqual([
    {
      commit: "default",
      kind: "publish",
      listeners: 1,
      store: "measured",
      version: 1,
    },
  ]);
});

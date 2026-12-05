// Keep-alive: a tile that was shown and is now hidden stays mounted; one that leaves, or was never shown, does not.
import { expect, test } from "bun:test";

import { realClock } from "@usespice/scheduling";

import { SlotKeep } from "@/tiles/slot-keep";

const settle = (): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, 0);
  return promise;
};

const keepOf = (max?: number) =>
  new SlotKeep("keep", max === undefined ? {} : { max }, realClock);

test("an effect re-run that flips active to inactive keeps the tile, it does not unmount it", async () => {
  const keep = keepOf(2);
  const release = keep.present("a", true);
  // What React does when `active` changes: tear the effect down, set it up again, in one commit.
  release();
  keep.present("a", false);
  await settle();
  expect(keep.mounted.get()).toEqual(["a"]);
});

test("a released tile leaves a microtask later; a hidden tile never shown is not kept", async () => {
  const keep = keepOf(2);
  const release = keep.present("a", true);
  keep.present("b", false);
  expect(keep.mounted.get()).toEqual(["a"]);
  release();
  expect(keep.mounted.get()).toEqual(["a"]);
  await settle();
  expect(keep.mounted.get()).toEqual([]);
});

test("kept tiles are bounded by max, most recently hidden first", async () => {
  const keep = keepOf(1);
  for (const text of ["a", "b"]) {
    keep.present(text, true)();
    keep.present(text, false);
  }
  await settle();
  expect(keep.mounted.get()).toEqual(["b"]);
});

// Flush kinds: what decides whether a derived publish is a transition (review B1).
import { expect, test } from "bun:test";

import { createDerivedStore } from "@/store/derived";
import { batch } from "@/store/flush";
import { createStore } from "@/store/store";

// Resolves after every queued microtask (and the microtasks they queue) has run.
const settle = (): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, 0);
  return promise;
};

test("a batch() inside a transition flush keeps derived publishes transitions", async () => {
  const source = createStore(0);
  source.subscribe(() => batch(() => {}));
  const derived = createDerivedStore({ name: "d", read: (get) => get(source) });
  const kinds: string[] = [];
  derived.subscribeCommits((commit) => kinds.push(commit.kind));
  source.set(1, { commit: "transition" });
  await settle();
  expect(kinds).toEqual(["transition"]);
});

test("default writes a batch publishes still make the derived publish a default commit", () => {
  const source = createStore(0);
  const derived = createDerivedStore({ name: "d", read: (get) => get(source) });
  const kinds: string[] = [];
  derived.subscribeCommits((commit) => kinds.push(commit.kind));
  batch(() => source.set(1));
  expect(kinds).toEqual(["default"]);
});

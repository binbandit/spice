// The listener list's round semantics and cost (review P1): stamps instead of copies.
import { expect, test } from "bun:test";

import { ListenerList } from "@/store/listener-list";

test("a round calls listeners removed during it, skips ones removed before it, and leaves new ones for later", () => {
  const list = new ListenerList<undefined>();
  const heard: string[] = [];
  const entries: { second?: ReturnType<typeof list.add> } = {};
  const removedEarly = list.add(() => heard.push("removed early"));
  list.remove(removedEarly);
  list.add(() => {
    heard.push("first");
    if (entries.second !== undefined) {
      list.remove(entries.second);
    }
    list.add(() => heard.push("late"));
  });
  entries.second = list.add(() => heard.push("second"));
  list.notify(undefined);
  expect(heard).toEqual(["first", "second"]);
  heard.length = 0;
  list.notify(undefined);
  expect(heard).toEqual(["first", "late"]);
});

test("compacting during a round keeps that round intact", () => {
  const list = new ListenerList<undefined>();
  const heard: number[] = [];
  const entries = Array.from({ length: 40 }, (_, index) =>
    list.add(() => heard.push(index))
  );
  const [first] = entries;
  if (first !== undefined) {
    list.remove(first);
  }
  list.add(() => {
    for (const entry of entries.slice(1, 30)) {
      list.remove(entry);
    }
  });
  list.notify(undefined);
  expect(heard).toEqual(Array.from({ length: 39 }, (_, index) => index + 1));
  heard.length = 0;
  list.notify(undefined);
  expect(heard).toEqual(Array.from({ length: 10 }, (_, index) => index + 30));
  expect(list.size).toBe(11);
});

test("a nested round started after a removal skips the removed listener", () => {
  const list = new ListenerList<number>();
  const heard: string[] = [];
  const holder: { victim?: ReturnType<typeof list.add> } = {};
  list.add((depth) => {
    heard.push(`outer ${depth}`);
    if (depth === 0 && holder.victim !== undefined) {
      list.remove(holder.victim);
      list.notify(1);
    }
  });
  holder.victim = list.add((depth) => heard.push(`victim ${depth}`));
  list.notify(0);
  expect(heard).toEqual(["outer 0", "outer 1", "victim 0"]);
});

test("subscribing and releasing 50,000 listeners stays linear", () => {
  const list = new ListenerList<undefined>();
  const started = performance.now();
  const entries = Array.from({ length: 50_000 }, () => list.add(() => {}));
  for (const entry of entries) {
    list.remove(entry);
  }
  expect(list.size).toBe(0);
  expect(performance.now() - started).toBeLessThan(500);
});

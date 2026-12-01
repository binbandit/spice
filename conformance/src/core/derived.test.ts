// Derived stores: dependency tracking, glitch-free propagation, commit kinds (spec 2.4, 3.5.7, 4.5 tests 10-14).
import { describe, expect, test } from "bun:test";

import type { ReadableStore } from "@/impl/types";
import { flushMicrotasks } from "@/support/async";
import { impl } from "@/support/harness";
import { recordCommits } from "@/support/record";

const { DerivedWriteError, batch, createDerivedStore, createStore } = impl.core;

const counted = <T>(
  name: string,
  read: (get: <U>(source: ReadableStore<U>) => U) => T
) => {
  const runs = { count: 0 };
  const store = createDerivedStore({
    name,
    read: (get) => {
      runs.count += 1;
      return read(get);
    },
  });
  return { runs, store };
};

describe("propagation", () => {
  test("10. a diamond publishes the sink once and reads it once per source write", () => {
    const a = createStore(1, { name: "a" });
    const b = createDerivedStore({ name: "b", read: (get) => get(a) + 1 });
    const c = createDerivedStore({ name: "c", read: (get) => get(a) * 10 });
    const d = counted("d", (get) => `${get(b)}/${get(c)}`);
    const { commits } = recordCommits(d.store);
    expect(d.store.get()).toBe("2/10");
    const readsBefore = d.runs.count;
    a.set(2);
    expect(commits).toEqual([{ kind: "default", value: "3/20", version: 1 }]);
    expect(d.runs.count - readsBefore).toBe(1);
  });

  test("the first computed value is version 0; each changed recompute adds one", () => {
    const a = createStore(1);
    const double = createDerivedStore({
      name: "double",
      read: (get) => get(a) * 2,
    });
    double.subscribe(() => {});
    expect([double.get(), double.version()]).toEqual([2, 0]);
    a.set(2);
    expect([double.get(), double.version()]).toEqual([4, 1]);
  });

  test("a recompute that equals the previous value does not publish", () => {
    const a = createStore(1);
    const parity = createDerivedStore({
      name: "parity",
      read: (get) => get(a) % 2,
    });
    const { commits } = recordCommits(parity);
    a.set(3);
    expect(commits).toEqual([]);
    expect(parity.version()).toBe(0);
  });

  test("a custom equals decides whether a recompute publishes", () => {
    const a = createStore({ items: [1, 2] });
    const items = createDerivedStore<number[]>({
      equals: (previous, next) => previous.join(",") === next.join(","),
      name: "items",
      read: (get) => [...get(a).items],
    });
    const { commits } = recordCommits(items);
    const first = items.get();
    a.set({ items: [1, 2] });
    expect(commits).toEqual([]);
    expect(items.get()).toBe(first);
    a.set({ items: [3] });
    expect(commits.map((commit) => commit.value)).toEqual([[3]]);
  });

  test("11. dynamic dependencies: after a branch switch the dropped store no longer triggers a read", () => {
    const useLeft = createStore(true, { name: "useLeft" });
    const left = createStore("L", { name: "left" });
    const right = createStore("R", { name: "right" });
    const picked = counted("picked", (get) =>
      get(useLeft) ? get(left) : get(right)
    );
    const { commits } = recordCommits(picked.store);
    expect(picked.store.dependencies()).toEqual(["useLeft", "left"]);
    useLeft.set(false);
    expect(picked.store.dependencies()).toEqual(["useLeft", "right"]);
    const reads = picked.runs.count;
    left.set("L2");
    expect(picked.runs.count).toBe(reads);
    right.set("R2");
    expect(commits.map((commit) => commit.value)).toEqual(["R", "R2"]);
  });
});

describe("commit kinds", () => {
  test("12. a transition write gives a transition publish of the derived store", async () => {
    const a = createStore(0, { name: "a" });
    const d = createDerivedStore({ name: "d", read: (get) => get(a) + 1 });
    const { commits } = recordCommits(d);
    a.set(1, { commit: "transition" });
    await flushMicrotasks();
    expect(commits).toEqual([{ kind: "transition", value: 2, version: 1 }]);
  });

  test("12. a default write and a transition write inside one batch give one default publish", async () => {
    const a = createStore(0, { name: "a" });
    const b = createStore(0, { name: "b" });
    const sum = createDerivedStore({
      name: "sum",
      read: (get) => get(a) + get(b),
    });
    const { commits } = recordCommits(sum);
    batch(() => {
      a.set(1, { commit: "transition" });
      b.set(10);
    });
    await flushMicrotasks();
    expect(commits).toEqual([{ kind: "default", value: 11, version: 1 }]);
  });

  test("a default write and a transition write in one tick give one default publish", async () => {
    const a = createStore(0, { name: "a" });
    const b = createStore(0, { name: "b" });
    const sum = createDerivedStore({
      name: "sum",
      read: (get) => get(a) + get(b),
    });
    const { commits } = recordCommits(sum);
    b.set(10, { commit: "transition" });
    a.set(1);
    await flushMicrotasks();
    expect(commits).toEqual([{ kind: "default", value: 11, version: 1 }]);
  });
});

describe("purity", () => {
  test("13. writing a dependency inside read throws DerivedWriteError", () => {
    const a = createStore(0, { name: "a" });
    const bad = createDerivedStore({
      name: "bad",
      read: (get) => {
        const value = get(a);
        a.set(value + 1);
        return value;
      },
    });
    expect(() => bad.get()).toThrow(DerivedWriteError);
    try {
      bad.get();
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).name).toBe("DerivedWriteError");
      expect((error as Error).message).toContain(
        'derived store "bad" wrote to "a" during read'
      );
    }
  });

  test("writing a store the read never gets is not detected", () => {
    const a = createStore(0, { name: "a" });
    const elsewhere = createStore(0, { name: "elsewhere" });
    const sneaky = createDerivedStore({
      name: "sneaky",
      read: (get) => {
        elsewhere.set(elsewhere.get() + 1);
        return get(a);
      },
    });
    expect(sneaky.get()).toBe(0);
    expect(elsewhere.get()).toBe(1);
  });
});

describe("pull mode", () => {
  test("14. an unobserved derived store recomputes on get only when a dependency version changed", () => {
    const a = createStore(1);
    const b = createStore(1);
    const sum = counted("sum", (get) => get(a) + get(b));
    expect(sum.store.get()).toBe(2);
    expect(sum.store.get()).toBe(2);
    expect(sum.runs.count).toBe(1);
    b.set(5);
    expect(sum.store.get()).toBe(6);
    expect(sum.runs.count).toBe(2);
    b.set(5);
    expect(sum.store.get()).toBe(6);
    expect(sum.runs.count).toBe(2);
  });

  test("nested derived stores pull through: a stale inner store recomputes before the outer one", () => {
    const a = createStore(1);
    const inner = createDerivedStore({
      name: "inner",
      read: (get) => get(a) * 2,
    });
    const outer = counted("outer", (get) => get(inner) + 1);
    expect(outer.store.get()).toBe(3);
    a.set(5);
    expect(outer.store.get()).toBe(11);
    expect(outer.runs.count).toBe(2);
  });
});

describe("observation", () => {
  test("observing a derived store observes its dependencies, and releasing it releases them", async () => {
    const log: string[] = [];
    const source = createStore(1, {
      name: "source",
      onObserved: () => {
        log.push("observed");
        return () => log.push("cleanup");
      },
    });
    const view = createDerivedStore({
      name: "view",
      read: (get) => get(source),
    });
    const stop = view.subscribe(() => {});
    expect(log).toEqual(["observed"]);
    stop();
    await flushMicrotasks();
    expect(log).toEqual(["observed", "cleanup"]);
  });

  test("holdCommits on a derived store follows sources without observing them", async () => {
    const log: string[] = [];
    const source = createStore(1, {
      name: "source",
      onObserved: () => {
        log.push("observed");
      },
    });
    const view = createDerivedStore({
      name: "view",
      read: (get) => get(source) * 2,
    });
    const kinds: string[] = [];
    view.holdCommits((commit) => kinds.push(commit.kind));
    source.set(2);
    await flushMicrotasks();
    expect(kinds).toEqual(["default"]);
    expect(log).toEqual([]);
  });
});

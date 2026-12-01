// Store core: writes, versions, publish timing, commit kinds and observation (spec 2.3, 3.5.1-6, 4.5 tests 1-9).
import { describe, expect, test } from "bun:test";

import type { Unsubscribe } from "@/impl/types";
import { flushMicrotasks } from "@/support/async";
import { impl } from "@/support/harness";
import { recordCommits } from "@/support/record";

const { batch, createStore } = impl.core;

const observedStore = () => {
  const log: string[] = [];
  const store = createStore(0, {
    onObserved: () => {
      log.push("observed");
      return () => log.push("cleanup");
    },
  });
  return { log, store };
};

describe("writes and versions", () => {
  test("1. setting an Object.is-equal value neither bumps the version nor notifies", () => {
    const value = { id: 1 };
    const store = createStore(value);
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    store.set(value);
    expect(store.version()).toBe(0);
    expect(calls).toBe(0);
  });

  test("NaN is equal to NaN and -0 differs from 0 (Object.is)", () => {
    const store = createStore(Number.NaN);
    store.set(Number.NaN);
    expect(store.version()).toBe(0);
    const zero = createStore(0);
    zero.set(-0);
    expect(zero.version()).toBe(1);
  });

  test("2. two default writes outside batch publish twice, synchronously, with versions 1 and 2", () => {
    const store = createStore(0);
    const { commits } = recordCommits(store);
    store.set(1);
    expect(commits).toEqual([{ kind: "default", value: 1, version: 1 }]);
    store.set(2);
    expect(commits).toEqual([
      { kind: "default", value: 1, version: 1 },
      { kind: "default", value: 2, version: 2 },
    ]);
  });

  test("the version is current before the publish runs", () => {
    const store = createStore("a");
    const seen: [string, number][] = [];
    store.subscribe(() => {
      seen.push([store.get(), store.version()]);
    });
    store.set("b", { commit: "transition" });
    expect([store.get(), store.version()]).toEqual(["b", 1]);
    expect(seen).toEqual([]);
  });

  test("update derives the next value from the current one", () => {
    const store = createStore(1);
    store.update((previous) => previous + 1);
    store.update((previous) => previous * 10, { commit: "transition" });
    expect(store.get()).toBe(20);
    expect(store.version()).toBe(2);
  });

  test("a store created without a name is named unnamed", () => {
    expect(createStore(0).name).toBe("unnamed");
    expect(createStore(0, { name: "counter" }).name).toBe("counter");
  });
});

describe("batch", () => {
  test("3. batch publishes each written store once, after the callback returns", () => {
    const a = createStore(0, { name: "a" });
    const b = createStore(0, { name: "b" });
    const log: string[] = [];
    a.subscribeCommits((commit) =>
      log.push(`a:${commit.kind}:${commit.version}:${a.get()}`)
    );
    b.subscribeCommits((commit) =>
      log.push(`b:${commit.kind}:${commit.version}:${b.get()}`)
    );
    const result = batch(() => {
      a.set(1);
      a.set(2);
      b.set(1);
      log.push("callback done");
      return "result";
    });
    expect(result).toBe("result");
    expect(log).toEqual(["callback done", "a:default:2:2", "b:default:1:1"]);
  });

  test("a nested batch publishes at the end of the outermost batch", () => {
    const store = createStore(0);
    const { commits } = recordCommits(store);
    batch(() => {
      batch(() => {
        store.set(1);
      });
      expect(commits).toEqual([]);
    });
    expect(commits).toEqual([{ kind: "default", value: 1, version: 1 }]);
  });

  test("a transition write inside batch still publishes on its own microtask", async () => {
    const store = createStore(0);
    const { commits } = recordCommits(store);
    batch(() => {
      store.set(1, { commit: "transition" });
    });
    expect(commits).toEqual([]);
    await flushMicrotasks();
    expect(commits).toEqual([{ kind: "transition", value: 1, version: 1 }]);
  });

  test("batch rethrows the callback error after publishing the writes it made", () => {
    const store = createStore(0);
    const { commits } = recordCommits(store);
    const boom = new Error("boom");
    expect(() =>
      batch(() => {
        store.set(1);
        throw boom;
      })
    ).toThrow(boom);
    expect(commits).toEqual([{ kind: "default", value: 1, version: 1 }]);
  });
});

describe("commit kinds", () => {
  test("4. transition writes in one tick coalesce into one transition publish of the latest version", async () => {
    const store = createStore(0);
    const { commits } = recordCommits(store);
    store.set(1, { commit: "transition" });
    store.set(2, { commit: "transition" });
    expect(commits).toEqual([]);
    await flushMicrotasks();
    expect(commits).toEqual([{ kind: "transition", value: 2, version: 2 }]);
  });

  test("5. a default write upgrades a pending transition publish: exactly one default publish", async () => {
    const store = createStore(0);
    const { commits } = recordCommits(store);
    store.set(1, { commit: "transition" });
    store.set(2);
    await flushMicrotasks();
    expect(commits).toEqual([{ kind: "default", value: 2, version: 2 }]);
  });
});

describe("publish order", () => {
  test("plain listeners run before commit listeners", () => {
    const store = createStore(0);
    const log: string[] = [];
    store.subscribeCommits(() => log.push("commit"));
    store.subscribe(() => log.push("plain"));
    store.set(1);
    expect(log).toEqual(["plain", "commit"]);
  });

  test("6. a listener removed during a publish still runs in that publish", () => {
    const store = createStore(0);
    const log: string[] = [];
    const second: { stop?: Unsubscribe } = {};
    store.subscribe(() => {
      log.push("first");
      second.stop?.();
    });
    second.stop = store.subscribe(() => log.push("second"));
    store.set(1);
    expect(log).toEqual(["first", "second"]);
    store.set(2);
    expect(log).toEqual(["first", "second", "first"]);
  });

  test("a listener added during a publish first runs on the next publish", () => {
    const store = createStore(0);
    const log: string[] = [];
    let added = false;
    store.subscribe(() => {
      log.push("first");
      if (!added) {
        added = true;
        store.subscribe(() => log.push("late"));
      }
    });
    store.set(1);
    expect(log).toEqual(["first"]);
    store.set(2);
    expect(log).toEqual(["first", "first", "late"]);
  });
});

describe("observation", () => {
  test("7. subscribe, subscribeCommits and observeWork share one onObserved; cleanup waits a microtask", async () => {
    const { log, store } = observedStore();
    const stops = [
      store.subscribe(() => {}),
      store.subscribeCommits(() => {}),
      store.observeWork(),
    ];
    expect(log).toEqual(["observed"]);
    for (const stop of stops) {
      stop();
    }
    expect(log).toEqual(["observed"]);
    await flushMicrotasks();
    expect(log).toEqual(["observed", "cleanup"]);
  });

  test("7. re-observing before the microtask cancels the pending cleanup", async () => {
    const { log, store } = observedStore();
    store.observeWork()();
    const stop = store.subscribe(() => {});
    await flushMicrotasks();
    expect(log).toEqual(["observed"]);
    stop();
    await flushMicrotasks();
    expect(log).toEqual(["observed", "cleanup"]);
  });

  test("observing again after the cleanup ran calls onObserved again", async () => {
    const { log, store } = observedStore();
    store.observeWork()();
    await flushMicrotasks();
    store.observeWork();
    expect(log).toEqual(["observed", "cleanup", "observed"]);
  });

  test("releasing an observer twice counts once", async () => {
    const { log, store } = observedStore();
    const first = store.observeWork();
    store.observeWork();
    first();
    first();
    await flushMicrotasks();
    expect(log).toEqual(["observed"]);
  });

  test("8. holdCommits receives commits but never calls onObserved", async () => {
    const { log, store } = observedStore();
    const commits: string[] = [];
    const stop = store.holdCommits((commit) => commits.push(commit.kind));
    store.set(1);
    store.set(2, { commit: "transition" });
    await flushMicrotasks();
    stop();
    expect(commits).toEqual(["default", "transition"]);
    expect(log).toEqual([]);
  });

  test("9. onObserved throwing releases the observers queued during it and rethrows", () => {
    let fail = true;
    let observed = 0;
    let inner = 0;
    const store = createStore(0, {
      onObserved: () => {
        observed += 1;
        if (fail) {
          store.subscribe(() => {
            inner += 1;
          });
          throw new Error("onObserved failed");
        }
      },
    });
    let outer = 0;
    expect(() =>
      store.subscribe(() => {
        outer += 1;
      })
    ).toThrow("onObserved failed");
    store.set(1);
    expect([outer, inner]).toEqual([0, 0]);
    fail = false;
    store.observeWork();
    expect(observed).toBe(2);
  });

  test("a store without onObserved can be observed and released freely", () => {
    const store = createStore(0);
    const stop = store.observeWork();
    stop();
    expect(store.get()).toBe(0);
  });

  test("dispose ends observation now and then calls onDispose, once", () => {
    const log: string[] = [];
    const store = createStore(0, {
      onDispose: () => log.push("disposed"),
      onObserved: () => {
        log.push("observed");
        return () => log.push("cleanup");
      },
    });
    store.observeWork();
    store.dispose();
    store.dispose();
    expect(log).toEqual(["observed", "cleanup", "disposed"]);
  });
});

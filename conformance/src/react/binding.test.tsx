// React binding: commit-kind delivery, equality skips, selector errors, catch-up, demand while mounted, Activity,
// Suspense for resources, urgent-over-transition consistency.

import { describe, expect, test } from "bun:test";

import { act, screen } from "@testing-library/react";
import { StrictMode, Suspense, use, useLayoutEffect, useState } from "react";

import type { Commit, HoldableStore } from "@/impl/types";
import { deferred, flushMicrotasks, never } from "@/support/async";
import type { Deferred } from "@/support/async";
import { ErrorBoundary, muteConsoleError } from "@/support/error-boundary";
import { Gate } from "@/support/gate";
import { impl } from "@/support/harness";
import { actOn, renderInAct } from "@/support/render";

const { ClassifiedFailure, createResourceStore, createStore } = impl.core;
const { useStoreValue } = impl.react;

interface Pair {
  readonly a: number;
  readonly b: number;
}
const selectA = (pair: Pair) => pair.a;
const selectB = (pair: Pair) => pair.b;
const PairReader = ({
  store,
  select,
}: {
  readonly store: HoldableStore<Pair>;
  readonly select: (pair: Pair) => number;
}) => <span>{useStoreValue(store, select)}</span>;
const sameLength = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length;
const requireValue = (value: number | null) => {
  if (value === null) {
    throw new Error("no value");
  }
  return value;
};

const observedStore = <T,>(initial: T, log: string[]) =>
  createStore(initial, {
    name: "observed",
    onObserved: () => {
      log.push("observed");
      return () => log.push("cleanup");
    },
  });

/** Wraps a store and counts how often a binding takes a commit hold, an observation or a subscription on it. */
const countingStore = <T,>(inner: HoldableStore<T>) => {
  const counts = { holds: 0, observations: 0, subscriptions: 0 };
  const store: HoldableStore<T> = {
    get: () => inner.get(),
    holdCommits: (listener) => {
      counts.holds += 1;
      return inner.holdCommits(listener);
    },
    name: inner.name,
    observeWork: () => {
      counts.observations += 1;
      return inner.observeWork();
    },
    subscribe: (listener) => {
      counts.subscriptions += 1;
      return inner.subscribe(listener);
    },
    subscribeCommits: (listener) => {
      counts.subscriptions += 1;
      return inner.subscribeCommits(listener);
    },
    version: () => inner.version(),
  };
  return { counts, store };
};

/** Logs `value` after every commit of the calling component (a render that React threw away is not logged). */
const useCommitLog = (log: unknown[], value: unknown) => {
  useLayoutEffect(() => {
    log.push(value);
  });
};

/** Renders a reader that suspends forever once the store holds 1. */
const renderSuspendingReader = (store: HoldableStore<number>) => {
  const Value = () => {
    const value = useStoreValue(store);
    if (value === 1) {
      use(never);
    }
    return <span>value {value}</span>;
  };
  return renderInAct(
    <Suspense fallback={<span>fallback</span>}>
      <Value />
    </Suspense>
  );
};

/** A resource whose reads are answered by hand. */
const manualResource = () => {
  const reads: Deferred<string | null>[] = [];
  const resource = createResourceStore<string>({
    name: "doc",
    read: () => {
      const read = deferred<string | null>();
      reads.push(read);
      return read.promise;
    },
  });
  return { reads, resource };
};

describe("commit kinds reach React as urgent or transition updates", () => {
  test("25. a default commit renders urgently: a value that suspends shows the Suspense fallback", async () => {
    const store = createStore(0, { name: "n" });
    await renderSuspendingReader(store);
    await actOn(() => store.set(1));
    expect(screen.getByText("fallback")).toBeTruthy();
  });

  test("25. a transition commit renders inside startTransition: React keeps the shown value instead of the fallback", async () => {
    const store = createStore(0, { name: "n" });
    await renderSuspendingReader(store);
    await actOn(() => store.set(1, { commit: "transition" }));
    expect(screen.queryByText("fallback")).toBeNull();
    expect(screen.getByText("value 0")).toBeTruthy();
  });

  test("31. an urgent render while a transition delivery is pending never shows an older value", async () => {
    const store = createStore<Pair>({ a: 0, b: 0 }, { name: "pair" });
    const rendered: number[] = [];
    const parent: { bump?: () => void } = {};
    const Reader = () => {
      const a = useStoreValue(store, selectA);
      useCommitLog(rendered, a);
      return <span>a {a}</span>;
    };
    const Parent = () => {
      const [, setTick] = useState(0);
      useLayoutEffect(() => {
        parent.bump = () => setTick((tick) => tick + 1);
      });
      return <Reader />;
    };
    await renderInAct(<Parent />);
    await act(async () => {
      store.set({ a: 1, b: 0 }, { commit: "transition" });
      // The transition publish lands (a microtask) before the urgent write and the urgent parent render.
      await flushMicrotasks();
      store.set({ a: 1, b: 1 });
      parent.bump?.();
    });
    // Committed values: the initial 0, then never 0 again (the urgent commit already shows 1).
    expect(rendered[0]).toBe(0);
    expect(rendered.slice(1)).not.toContain(0);
    expect(screen.getByText("a 1")).toBeTruthy();
  });
});

describe("delivery", () => {
  test("changing fields sees the latest skipped write without another publish", async () => {
    const store = createStore<Pair>({ a: 1, b: 2 });
    const commits: unknown[] = [];
    const Reader = ({ field }: { readonly field: keyof Pair }) => {
      const value = useStoreValue(store, (pair) => pair[field]);
      useCommitLog(commits, value);
      return <span>{value}</span>;
    };
    const { rerender } = await renderInAct(<Reader field="a" />);
    await actOn(() => store.set({ a: 1, b: 3 }));
    await actOn(() => store.set({ a: 1, b: 4 }));
    expect(commits).toEqual([1]);
    await actOn(() => rerender(<Reader field="b" />));
    expect(screen.getByText("4")).toBeTruthy();
    expect(commits).not.toContain(2);
  });

  test("a newly selected field is valid even if it was missing from the original snapshot", async () => {
    const store = createStore<{ a: string; b?: string }>({ a: "one" });
    const Reader = ({ showB }: { readonly showB: boolean }) => {
      const field = useStoreValue(store, (pair) => {
        const value = showB ? pair.b : pair.a;
        if (value === undefined) {
          throw new Error("missing field");
        }
        return value;
      });
      return <span>{field}</span>;
    };
    const { rerender } = await renderInAct(<Reader showB={false} />);
    await actOn(() => store.set({ a: "one", b: "two" }));
    await actOn(() => rerender(<Reader showB />));
    expect(screen.getByText("two")).toBeTruthy();
  });

  test("an urgent equal selection confirms the latest snapshot over a pending transition", async () => {
    const store = createStore<Pair>({ a: 0, b: 0 });
    const { rerender } = await renderInAct(
      <PairReader store={store} select={selectA} />
    );
    await act(async () => {
      store.set({ a: 1, b: 2 }, { commit: "transition" });
      await flushMicrotasks();
      store.set({ a: 1, b: 3 });
    });
    expect(screen.getByText("1")).toBeTruthy();
    await actOn(() => rerender(<PairReader store={store} select={selectB} />));
    expect(screen.getByText("3")).toBeTruthy();
  });

  test("a selector can still skip the latest snapshot before another selector needs it", async () => {
    const store = createStore<Pair>({ a: 0, b: 2 });
    const { rerender } = await renderInAct(
      <PairReader store={store} select={selectA} />
    );
    await actOn(() => store.set({ a: 0, b: 4 }));
    await actOn(() =>
      rerender(<PairReader store={store} select={(pair) => pair.b % 2} />)
    );
    expect(screen.getByText("0")).toBeTruthy();
    await actOn(() => rerender(<PairReader store={store} select={selectB} />));
    expect(screen.getByText("4")).toBeTruthy();
  });

  test("a skipped write between a selector change and layout remains current on the next render", async () => {
    const store = createStore<Pair>({ a: 0, b: 1 });
    const Writer = ({ active }: { readonly active: boolean }) => {
      useLayoutEffect(() => {
        if (active) {
          store.set({ a: 0, b: 2 });
        }
      }, [active]);
      return null;
    };
    const view = (active: boolean) => (
      <>
        <Writer active={active} />
        <PairReader store={store} select={active ? selectB : selectA} />
      </>
    );
    const { rerender } = await renderInAct(view(false));
    await actOn(() => store.set({ a: 0, b: 2 }));
    await actOn(() => rerender(view(true)));
    await actOn(() => rerender(view(true)));
    expect(screen.getByText("2")).toBeTruthy();
  });

  test("a selector error on a skipped snapshot reaches the boundary and a retry recovers", async () => {
    const store = createStore<Pair>({ a: 1, b: 2 });
    const checked = (pair: Pair) => {
      if (pair.b < 0) {
        throw new Error("negative");
      }
      return pair.b;
    };
    const view = (check: boolean, attempt: number) => (
      <ErrorBoundary key={attempt}>
        <PairReader store={store} select={check ? checked : selectA} />
      </ErrorBoundary>
    );
    const { rerender } = await renderInAct(view(false, 0));
    await actOn(() => store.set({ a: 1, b: -1 }));
    const restore = muteConsoleError();
    try {
      await actOn(() => rerender(view(true, 0)));
    } finally {
      restore();
    }
    expect(screen.getByText("caught: negative")).toBeTruthy();
    await actOn(() => store.set({ a: 1, b: 3 }));
    await actOn(() => rerender(view(true, 1)));
    expect(screen.getByText("3")).toBeTruthy();
  });

  test("skipped versions stay local to their store and mount under StrictMode", async () => {
    const first = createStore<Pair>({ a: 0, b: 1 });
    const second = createStore<Pair>({ a: 0, b: 2 });
    const view = (other: boolean, id: number) => (
      <StrictMode>
        <PairReader
          key={id}
          store={other ? second : first}
          select={other ? selectB : selectA}
        />
      </StrictMode>
    );
    const { rerender } = await renderInAct(view(false, 0));
    await actOn(() => first.set({ a: 0, b: 3 }));
    await actOn(() => rerender(view(true, 0)));
    expect(screen.getByText("2")).toBeTruthy();
    await actOn(() => rerender(view(false, 1)));
    await actOn(() => first.set({ a: 4, b: 5 }));
    expect(screen.getByText("4")).toBeTruthy();
  });

  test("26. an equal selection does not re-render", async () => {
    const store = createStore<Pair>({ a: 1, b: 1 }, { name: "pair" });
    const commits: unknown[] = [];
    const Reader = () => {
      const a = useStoreValue(store, selectA);
      useCommitLog(commits, a);
      return <span>a {a}</span>;
    };
    await renderInAct(<Reader />);
    await actOn(() => store.set({ a: 1, b: 2 }));
    expect(commits).toEqual([1]);
    await actOn(() => store.set({ a: 2, b: 2 }));
    expect(commits).toEqual([1, 2]);
    expect(screen.getByText("a 2")).toBeTruthy();
  });

  test("a custom equals decides whether a new selection re-renders", async () => {
    const store = createStore<readonly number[]>([1, 2], { name: "list" });
    const commits: unknown[] = [];
    const Reader = () => {
      const list = useStoreValue(store, undefined, sameLength);
      useCommitLog(commits, list);
      return <span>{list.join(",")}</span>;
    };
    await renderInAct(<Reader />);
    await actOn(() => store.set([3, 4]));
    expect(commits).toEqual([[1, 2]]);
    expect(screen.getByText("1,2")).toBeTruthy();
  });

  test("27. a selector that throws on a new snapshot reaches the nearest error boundary", async () => {
    const store = createStore<number | null>(1, { name: "maybe" });
    const Reader = () => (
      <span>value {useStoreValue(store, requireValue)}</span>
    );
    await renderInAct(
      <ErrorBoundary>
        <Reader />
      </ErrorBoundary>
    );
    const restore = muteConsoleError();
    try {
      await actOn(() => store.set(null));
    } finally {
      restore();
    }
    expect(screen.getByText("caught: no value")).toBeTruthy();
  });

  test("28. a write between render and the passive effect is caught up by version, with one commit hold", async () => {
    const inner = createStore(0, { name: "early" });
    const { counts, store } = countingStore(inner);
    // Layout effects run before the reader's binding is committed, so this publish is not delivered to it.
    const EarlyWriter = () => {
      useLayoutEffect(() => {
        inner.set(1);
      }, []);
      return null;
    };
    const Reader = () => <span>value {useStoreValue(store)}</span>;
    await renderInAct(
      <>
        <EarlyWriter />
        <Reader />
      </>
    );
    expect(screen.getByText("value 1")).toBeTruthy();
    expect(counts.holds).toBe(1);
  });

  test("components reading one store share one commit hold and one observation", async () => {
    const { counts, store } = countingStore(createStore(0, { name: "shared" }));
    const Reader = ({ label }: { readonly label: string }) => (
      <span>
        {label} {useStoreValue(store)}
      </span>
    );
    await renderInAct(
      <>
        <Reader label="one" />
        <Reader label="two" />
        <Reader label="three" />
      </>
    );
    expect(counts).toEqual({ holds: 1, observations: 1, subscriptions: 0 });
  });

  test("a store without holdCommits is bound through subscribeCommits", async () => {
    const inner = createStore(0, { name: "plain" });
    const store = {
      get: () => inner.get(),
      name: "plain",
      subscribe: (listener: () => void) => inner.subscribe(listener),
      subscribeCommits: (listener: (commit: Commit) => void) =>
        inner.subscribeCommits(listener),
      version: () => inner.version(),
    };
    const Reader = () => <span>plain {useStoreValue(store)}</span>;
    await renderInAct(<Reader />);
    await actOn(() => inner.set(3));
    expect(screen.getByText("plain 3")).toBeTruthy();
  });

  test("an object with a value store reads that store", async () => {
    const handle = { value: createStore("hello", { name: "greeting" }) };
    const Reader = () => <span>{useStoreValue(handle)}</span>;
    await renderInAct(<Reader />);
    await actOn(() => handle.value.set("bye"));
    expect(screen.getByText("bye")).toBeTruthy();
  });

  test("a new selector re-selects the current snapshot", async () => {
    const store = createStore({ a: "A", b: "B" }, { name: "pair" });
    const Reader = ({ field }: { readonly field: "a" | "b" }) => (
      <span>{useStoreValue(store, (pair) => pair[field])}</span>
    );
    const { rerender } = await renderInAct(<Reader field="a" />);
    expect(screen.getByText("A")).toBeTruthy();
    await actOn(() => rerender(<Reader field="b" />));
    expect(screen.getByText("B")).toBeTruthy();
  });
});

describe("demand follows mounted effects", () => {
  test("revealing an Activity reuses a hidden equal delivery without repeating it", async () => {
    const store = createStore<Pair>({ a: 1, b: 2 });
    const selections: number[] = [];
    const track = (pair: Pair) => {
      selections.push(pair.b);
      return pair.a;
    };
    const view = (mode: "visible" | "hidden", showB = false) => (
      <Gate mode={mode}>
        <PairReader store={store} select={showB ? selectB : track} />
      </Gate>
    );
    const { rerender } = await renderInAct(view("visible"));
    await actOn(() => rerender(view("hidden")));
    await actOn(() => store.set({ a: 1, b: 3 }));
    await actOn(() => rerender(view("visible")));
    expect(selections).toEqual([2, 3]);
    await actOn(() => rerender(view("hidden")));
    await actOn(() => store.set({ a: 1, b: 4 }));
    await actOn(() => rerender(view("visible", true)));
    expect(screen.getByText("4")).toBeTruthy();
  });

  test("a mounted reader observes the store; unmounting releases it a microtask later", async () => {
    const log: string[] = [];
    const store = observedStore(0, log);
    const Reader = () => <span>{useStoreValue(store)}</span>;
    const { unmount } = await renderInAct(<Reader />);
    expect(log).toEqual(["observed"]);
    unmount();
    expect(log).toEqual(["observed"]);
    await flushMicrotasks();
    expect(log).toEqual(["observed", "cleanup"]);
  });

  test("StrictMode's double effects observe once and never clean up in between", async () => {
    const log: string[] = [];
    const store = observedStore(0, log);
    const Reader = () => <span>{useStoreValue(store)}</span>;
    await renderInAct(
      <StrictMode>
        <Reader />
      </StrictMode>
    );
    expect(log).toEqual(["observed"]);
  });

  test("29. a reader inside a hidden Activity stops observing, still receives commits, and observes again when shown", async () => {
    const log: string[] = [];
    const store = observedStore(0, log);
    const Reader = () => <span>value {useStoreValue(store)}</span>;
    const { container, rerender } = await renderInAct(
      <Gate mode="visible">
        <Reader />
      </Gate>
    );
    expect(log).toEqual(["observed"]);
    await actOn(() =>
      rerender(
        <Gate mode="hidden">
          <Reader />
        </Gate>
      )
    );
    expect(log).toEqual(["observed", "cleanup"]);
    await actOn(() => store.set(5));
    expect(container.textContent).toBe("value 5");
    expect(log).toEqual(["observed", "cleanup"]);
    await actOn(() =>
      rerender(
        <Gate mode="visible">
          <Reader />
        </Gate>
      )
    );
    expect(log).toEqual(["observed", "cleanup", "observed"]);
    expect(screen.getByText("value 5")).toBeTruthy();
  });
});

describe("resources suspend on their first load", () => {
  test("30. the first load suspends; a refresh keeps showing the previous snapshot", async () => {
    const { reads, resource } = manualResource();
    const View = () => {
      const snapshot = useStoreValue(resource);
      return (
        <span>
          {snapshot.status === "ready"
            ? `ready ${snapshot.value}`
            : snapshot.status}
        </span>
      );
    };
    await renderInAct(
      <Suspense fallback={<span>fallback</span>}>
        <View />
      </Suspense>
    );
    expect(screen.getByText("fallback")).toBeTruthy();
    expect(reads).toHaveLength(1);
    await actOn(() => reads[0]?.resolve("one"));
    expect(screen.getByText("ready one")).toBeTruthy();
    await actOn(() => {
      resource.refresh();
    });
    expect(resource.snapshots.get().status).toBe("loading");
    expect(screen.queryByText("fallback")).toBeNull();
    expect(screen.getByText("ready one")).toBeTruthy();
    await actOn(() => reads[1]?.resolve("two"));
    expect(screen.getByText("ready two")).toBeTruthy();
  });

  test("a settled failure renders as a failed snapshot instead of throwing", async () => {
    const { reads, resource } = manualResource();
    const View = () => {
      const snapshot = useStoreValue(resource);
      return (
        <span>
          {snapshot.status === "failed"
            ? `failed ${snapshot.failure.code}`
            : snapshot.status}
        </span>
      );
    };
    await renderInAct(
      <Suspense fallback={<span>fallback</span>}>
        <View />
      </Suspense>
    );
    await actOn(() =>
      reads[0]?.reject(new ClassifiedFailure({ code: "offline" }))
    );
    expect(screen.getByText("failed offline")).toBeTruthy();
  });

  test("a selector applies to the settled snapshot", async () => {
    const { reads, resource } = manualResource();
    const View = () => (
      <span>
        {useStoreValue(resource, (snapshot) =>
          snapshot.status === "ready" ? snapshot.value.length : -1
        )}
      </span>
    );
    await renderInAct(
      <Suspense fallback={<span>fallback</span>}>
        <View />
      </Suspense>
    );
    await actOn(() => reads[0]?.resolve("four"));
    expect(screen.getByText("4")).toBeTruthy();
  });
});

// React binding: commit-kind delivery, equality skips, selector errors, catch-up, demand while mounted, Activity,
// Suspense for resources, urgent-over-transition consistency.

import { describe, expect, test } from "bun:test";

import { act, screen, waitFor } from "@testing-library/react";
import {
  StrictMode,
  Suspense,
  startTransition,
  use,
  useInsertionEffect,
  useLayoutEffect,
  useState,
} from "react";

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
const neverEqual = () => false;
const selectLog = (state: { readonly log: readonly string[] }) => state.log;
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

/** Suspends forever while `held`, so a transition that turns it on stays pending. */
const Held = ({ held }: { readonly held: boolean }) => {
  if (held) {
    use(never);
  }
  return null;
};

const HeldAtOne = ({ store }: { readonly store: HoldableStore<Pair> }) => (
  <Held held={useStoreValue(store, selectA) === 1} />
);

/** Reads `a` twice once `both` is set (`b` before that), and suspends while the first read is above `limit`. */
const TwoReads = ({
  store,
  both,
  limit,
}: {
  readonly store: HoldableStore<Pair>;
  readonly both: boolean;
  readonly limit: number;
}) => {
  const left = useStoreValue(store, selectA);
  const right = useStoreValue(store, both ? selectA : selectB);
  if (left > limit) {
    use(never);
  }
  return (
    <span>
      {left},{right}
    </span>
  );
};

/** Counts how many of the snapshots passed through `track` are still in memory. */
const trackedSnapshots = () => {
  const refs: WeakRef<object>[] = [];
  const track = <T extends object>(snapshot: T): T => {
    refs.push(new WeakRef(snapshot));
    return snapshot;
  };
  const countLive = async () => {
    // A tracked snapshot stays alive until the task that created its WeakRef ends.
    await flushMicrotasks();
    Bun.gc(true);
    await flushMicrotasks();
    Bun.gc(true);
    return refs.filter((ref) => ref.deref() !== undefined).length;
  };
  return { countLive, track };
};
// The collector may miss the odd snapshot, so the tests write far more of them than they allow to stay.
const fewSnapshots = 3;
const manyWrites = 60;

/** Makes `manyWrites` writes one after another, each with its own React update. */
const writeEach = async (write: (count: number) => void) => {
  for (let count = 1; count <= manyWrites; count += 1) {
    // oxlint-disable-next-line no-await-in-loop -- each write needs to land before the next one
    await actOn(() => write(count));
  }
};

/** Lets React schedule its own work, so a transition renders in time slices that other tasks can interrupt. */
const withoutAct = async (run: () => Promise<void>) => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  try {
    await run();
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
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

  test("a write between a selector change and layout that only the new selector sees is shown", async () => {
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
    await actOn(() => rerender(view(true)));
    expect(screen.getByText("2")).toBeTruthy();
  });

  test("a write during the render of a selector change is shown when only the new selector sees it", async () => {
    const store = createStore<Pair>({ a: 0, b: 1 });
    const Writer = ({ value }: { readonly value: number }) => {
      if (store.get().b !== value) {
        store.set({ a: 0, b: value });
      }
      return null;
    };
    const view = (select: (pair: Pair) => number, value: number) => (
      <>
        <PairReader select={select} store={store} />
        <Writer value={value} />
      </>
    );
    const { rerender } = await renderInAct(view(selectA, 1));
    await actOn(() => rerender(view(selectB, 2)));
    expect(screen.getByText("2")).toBeTruthy();
  });

  test("a selector change while a transition is pending sees the latest skipped write, not the transition", async () => {
    const store = createStore<Pair>({ a: 0, b: 1 });
    const view = (select: (pair: Pair) => number) => (
      <Suspense fallback={<span>fallback</span>}>
        <HeldAtOne store={store} />
        <PairReader store={store} select={select} />
      </Suspense>
    );
    const { rerender } = await renderInAct(view(selectA));
    await actOn(() => store.set({ a: 0, b: 2 }));
    await actOn(() => store.set({ a: 1, b: 3 }, { commit: "transition" }));
    await actOn(() => rerender(view(selectB)));
    expect(screen.getByText("2")).toBeTruthy();
    await actOn(() => store.set({ a: 2, b: 4 }));
    expect(screen.getByText("4")).toBeTruthy();
  });

  test("reads that switch to one field agree while transitions they skipped are pending", async () => {
    const store = createStore<Pair>({ a: 0, b: 0 });
    const view = (both: boolean) => (
      <Suspense fallback={<span>fallback</span>}>
        <TwoReads both={both} limit={0} store={store} />
      </Suspense>
    );
    const { rerender } = await renderInAct(view(false));
    // The second read skips the first two transitions and waits for the third.
    await actOn(() => store.set({ a: 1, b: 0 }, { commit: "transition" }));
    await actOn(() => store.set({ a: 2, b: 0 }, { commit: "transition" }));
    await actOn(() => store.set({ a: 3, b: 1 }, { commit: "transition" }));
    await actOn(() => rerender(view(true)));
    expect(screen.getByText("0,0")).toBeTruthy();
  });

  test("reads that switch to one field agree on a transition that already landed", async () => {
    const store = createStore<Pair>({ a: 0, b: 0 });
    const view = (both: boolean) => (
      <Suspense fallback={<span>fallback</span>}>
        <TwoReads both={both} limit={1} store={store} />
      </Suspense>
    );
    const { rerender } = await renderInAct(view(false));
    // The second read skips the first transition, which lands, and waits for the second.
    await actOn(() => store.set({ a: 1, b: 0 }, { commit: "transition" }));
    await actOn(() => store.set({ a: 2, b: 1 }, { commit: "transition" }));
    await actOn(() => rerender(view(true)));
    expect(screen.getByText("1,1")).toBeTruthy();
  });

  test("a selector change shows a transition the reader skipped at once when none waits", async () => {
    const store = createStore<Pair>({ a: 0, b: 1 });
    const commits: unknown[] = [];
    const Reader = ({
      select,
    }: {
      readonly select: (pair: Pair) => number;
    }) => {
      useCommitLog(commits, useStoreValue(store, select));
      return null;
    };
    const { rerender } = await renderInAct(<Reader select={selectA} />);
    await actOn(() => store.set({ a: 0, b: 2 }, { commit: "transition" }));
    await actOn(() => rerender(<Reader select={selectB} />));
    expect(commits).toEqual([0, 2]);
  });

  test("a selector change does not show a transition the reader skipped before the other readers do", async () => {
    const store = createStore<Pair>({ a: 0, b: 1 });
    const HeldAtTwo = () => <Held held={useStoreValue(store, selectB) === 2} />;
    const view = (select: (pair: Pair) => number) => (
      <Suspense fallback={<span>fallback</span>}>
        <HeldAtTwo />
        <PairReader select={select} store={store} />
        <PairReader select={selectB} store={store} />
      </Suspense>
    );
    const { container, rerender } = await renderInAct(view(selectA));
    await actOn(() => store.set({ a: 0, b: 2 }, { commit: "transition" }));
    await actOn(() => rerender(view(selectB)));
    expect(container.textContent).toBe("11");
    await actOn(() => store.set({ a: 0, b: 3 }, { commit: "transition" }));
    expect(container.textContent).toBe("33");
  });

  test("a selector change shows nothing older than what landed while a newer transition waits", async () => {
    const store = createStore<Pair>({ a: 0, b: 0 });
    // Publishes the second transition while React renders the first, and keeps the time slice busy until it ends.
    const Interrupted = () => {
      const a = useStoreValue(store, selectA);
      if (a === 1 && store.get().b === 0) {
        store.set({ a: 1, b: 1 }, { commit: "transition" });
        Bun.sleepSync(20);
      }
      return <span>{a}</span>;
    };
    const HeldAtB = () => <Held held={useStoreValue(store, selectB) === 1} />;
    const view = (select: (pair: Pair) => number) => (
      <Suspense fallback={<span>fallback</span>}>
        <Interrupted />
        <HeldAtB />
        <PairReader select={select} store={store} />
      </Suspense>
    );
    const { container, rerender } = await renderInAct(view(() => 0));
    await withoutAct(async () => {
      store.set({ a: 1, b: 0 }, { commit: "transition" });
      await waitFor(() => expect(container.textContent).toBe("10"));
    });
    await actOn(() => rerender(view(selectA)));
    expect(container.textContent).toBe("11");
  });

  test("a transition that changes a value and a selector never paints readers that disagree", async () => {
    const store = createStore<Pair>({ a: 0, b: 0 });
    const field = createStore<"a" | "b">("a");
    const painted: (string | null)[] = [];
    const App = () => {
      const select = useStoreValue(field) === "a" ? selectA : selectB;
      return (
        <>
          <PairReader select={selectB} store={store} />
          <PairReader select={select} store={store} />
        </>
      );
    };
    const { container } = await renderInAct(<App />);
    const observer = new MutationObserver(() => {
      painted.push(container.textContent);
    });
    observer.observe(container, { characterData: true, subtree: true });
    await withoutAct(async () => {
      store.set({ a: 0, b: 1 }, { commit: "transition" });
      field.set("b", { commit: "transition" });
      await waitFor(() => expect(container.textContent).toBe("11"));
    });
    observer.disconnect();
    expect(painted).toEqual(["11"]);
  });

  test("transitions a suspended reader skips stay pending for the other readers", async () => {
    const store = createStore<Pair>({ a: 0, b: 0 });
    const { container } = await renderInAct(
      <Suspense fallback={<span>fallback</span>}>
        <HeldAtOne store={store} />
        <PairReader store={store} select={selectA} />
        <PairReader store={store} select={selectB} />
      </Suspense>
    );
    await actOn(() => store.set({ a: 1, b: 0 }, { commit: "transition" }));
    await actOn(() => store.set({ a: 1, b: 1 }, { commit: "transition" }));
    expect(container.textContent).toBe("00");
    await actOn(() => store.set({ a: 2, b: 1 }, { commit: "transition" }));
    expect(container.textContent).toBe("21");
  });

  test("a render React throws away leaves the committed reader and its selector alone", async () => {
    const store = createStore<Pair>({ a: 0, b: 1 });
    const commits: unknown[] = [];
    const Reader = ({ field }: { readonly field: keyof Pair }) => {
      const value = useStoreValue(store, (pair) => pair[field]);
      useCommitLog(commits, `${field}${value}`);
      return null;
    };
    const view = (field: keyof Pair, held: boolean) => (
      <Suspense fallback={<span>fallback</span>}>
        <Reader field={field} />
        <Held held={held} />
      </Suspense>
    );
    const { rerender } = await renderInAct(view("a", false));
    await actOn(() => startTransition(() => rerender(view("b", true))));
    await actOn(() => store.set({ a: 0, b: 2 }));
    expect(commits).toEqual(["a0"]);
    await actOn(() => store.set({ a: 3, b: 2 }));
    expect(commits).toEqual(["a0", "a3"]);
    await actOn(() => rerender(view("b", false)));
    expect(commits).toEqual(["a0", "a3", "b2"]);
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

  test("a transition left waiting on a store does not come back after a switch to another store and back", async () => {
    const first = createStore<Pair>({ a: 0, b: 0 });
    const second = createStore<Pair>({ a: 9, b: 9 });
    const gate = deferred<undefined>();
    const HeldUntilOpen = () => {
      if (useStoreValue(first, selectB) === 1) {
        use(gate.promise);
      }
      return null;
    };
    const view = (store: HoldableStore<Pair>) => (
      <Suspense fallback={<span>fallback</span>}>
        <HeldUntilOpen />
        <PairReader select={selectA} store={store} />
      </Suspense>
    );
    const { container, rerender } = await renderInAct(view(first));
    await actOn(() => first.set({ a: 1, b: 1 }, { commit: "transition" }));
    await actOn(() => rerender(view(second)));
    await actOn(() => first.set({ a: 2, b: 1 }, { commit: "transition" }));
    await actOn(() => rerender(view(first)));
    await actOn(() => gate.resolve(undefined));
    expect(container.textContent).toBe("2");
    await actOn(() => first.set({ a: 3, b: 1 }));
    expect(container.textContent).toBe("3");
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

  test("an equal selection does not re-render after a transition landed either", async () => {
    const store = createStore<Pair>({ a: 0, b: 0 });
    const rendered: number[] = [];
    const Reader = () => {
      const a = useStoreValue(store, selectA);
      rendered.push(a);
      return <span>{a}</span>;
    };
    await renderInAct(<Reader />);
    await actOn(() => store.set({ a: 1, b: 0 }, { commit: "transition" }));
    expect(rendered).toEqual([0, 1]);
    await actOn(() => store.set({ a: 1, b: 1 }));
    await actOn(() => store.set({ a: 1, b: 2 }, { commit: "transition" }));
    expect(rendered).toEqual([0, 1]);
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

  test("an equals that never agrees renders every write, even with the same value", async () => {
    const log: string[] = [];
    const store = createStore({ log });
    const Reader = () => (
      <span>{useStoreValue(store, selectLog, neverEqual).join(",")}</span>
    );
    await renderInAct(<Reader />);
    await actOn(() => {
      log.push("one");
      store.set({ log });
    });
    expect(screen.getByText("one")).toBeTruthy();
    await actOn(() => {
      log.push("two");
      store.set({ log }, { commit: "transition" });
    });
    expect(screen.getByText("one,two")).toBeTruthy();
  });

  test("changing only equals checks a value again that the previous equals kept", async () => {
    interface Note {
      readonly id: number;
      readonly title: string;
    }
    const sameId = (a: Note, b: Note) => a.id === b.id;
    const store = createStore<Record<"first" | "second", Note>>({
      first: { id: 1, title: "first" },
      second: { id: 1, title: "second" },
    });
    const selectFirst = (notes: Record<"first" | "second", Note>) =>
      notes.first;
    const selectSecond = (notes: Record<"first" | "second", Note>) =>
      notes.second;
    const Reader = ({
      select,
      equals,
    }: {
      readonly select: typeof selectFirst;
      readonly equals: typeof sameId;
    }) => <span>{useStoreValue(store, select, equals).title}</span>;
    const { rerender } = await renderInAct(
      <Reader equals={sameId} select={selectFirst} />
    );
    await actOn(() =>
      rerender(<Reader equals={sameId} select={selectSecond} />)
    );
    expect(screen.getByText("first")).toBeTruthy();
    await actOn(() =>
      rerender(<Reader equals={Object.is} select={selectSecond} />)
    );
    expect(screen.getByText("second")).toBeTruthy();
    // The same for a delivery the previous equals skipped.
    await actOn(() =>
      rerender(<Reader equals={sameId} select={selectSecond} />)
    );
    await actOn(() =>
      store.update((notes) => ({ ...notes, second: { id: 1, title: "third" } }))
    );
    expect(screen.getByText("second")).toBeTruthy();
    await actOn(() =>
      rerender(<Reader equals={Object.is} select={selectSecond} />)
    );
    expect(screen.getByText("third")).toBeTruthy();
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
    // Runs before the reader holds commits, so this publish is not delivered to it.
    const EarlyWriter = () => {
      useInsertionEffect(() => {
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

describe("readers keep only the snapshot they may still need", () => {
  test("selections that last changed at different times all let their old snapshots go, without a render", async () => {
    const { countLive, track } = trackedSnapshots();
    const store = createStore(track({ n: 0, title: "same" }));
    const commits: unknown[] = [];
    const Reader = ({ from }: { readonly from: number }) => {
      const label = useStoreValue(store, ({ n, title }) =>
        n < from ? "early" : title
      );
      useCommitLog(commits, from);
      return <span>{label}</span>;
    };
    // Each reader has its own parent element. React then keeps the state from before a reader's last render.
    const rows = Array.from({ length: 20 }, (_, from) => (
      <p key={from}>
        <Reader from={from} />
      </p>
    ));
    await renderInAct(rows);
    for (let n = 1; n <= manyWrites; n += 1) {
      act(() => store.set(track({ n, title: "same" })));
    }
    expect(screen.getAllByText("same")).toHaveLength(rows.length);
    // Every reader mounts once, and all but the first change their selection once.
    expect(commits).toHaveLength(rows.length * 2 - 1);
    expect(await countLive()).toBeLessThanOrEqual(fewSnapshots);
  });

  test("a selection that never changes does not keep the render that first made it", async () => {
    const { countLive, track } = trackedSnapshots();
    const frames = createStore(track({ key: "title", n: 0 }));
    const labels = createStore<Record<string, string>>({ title: "label" });
    const Reader = () => {
      const frame = useStoreValue(frames);
      // This selector closes over `frame`, so keeping the selector would keep that frame.
      const label = useStoreValue(labels, (all) => all[frame.key]);
      return (
        <span>
          {label} {frame.n}
        </span>
      );
    };
    const { rerender } = await renderInAct(null);
    // One more reader mounts with every frame, so each makes its first selection from another one.
    for (let n = 1; n <= manyWrites; n += 1) {
      act(() => frames.set(track({ key: "title", n })));
      rerender(Array.from({ length: n }, (_, index) => <Reader key={index} />));
    }
    expect(screen.getAllByText(`label ${manyWrites}`)).toHaveLength(manyWrites);
    expect(await countLive()).toBeLessThanOrEqual(fewSnapshots);
  });

  test("readers that skipped only transitions let their old snapshots go too", async () => {
    const { countLive, track } = trackedSnapshots();
    const store = createStore(track({ n: 0 }));
    const readers = Array.from({ length: 20 }, (_, from) => from);
    const Reader = ({ from }: { readonly from: number }) => (
      <span>
        {useStoreValue(store, ({ n }) => (n < from ? "early" : "on"))}
      </span>
    );
    await renderInAct(
      readers.map((from) => (
        <p key={from}>
          <Reader from={from} />
        </p>
      ))
    );
    await writeEach((n) => {
      store.set(track({ n }), { commit: "transition" });
    });
    expect(screen.getAllByText("on")).toHaveLength(readers.length);
    expect(await countLive()).toBeLessThanOrEqual(fewSnapshots);
  });

  test("a suspended reader does not keep a snapshot of every equal transition that follows", async () => {
    const { countLive, track } = trackedSnapshots();
    const store = createStore<Pair>(track({ a: 0, b: 0 }));
    await renderInAct(
      <Suspense fallback={<span>fallback</span>}>
        <HeldAtOne store={store} />
      </Suspense>
    );
    await writeEach((b) => {
      store.set(track({ a: 1, b }), { commit: "transition" });
    });
    expect(await countLive()).toBeLessThanOrEqual(fewSnapshots);
  });

  test("readers that switch to a store at different times keep no older snapshot", async () => {
    const { countLive, track } = trackedSnapshots();
    const store = createStore<Pair>(track({ a: 1, b: 0 }));
    const other = createStore<Pair>({ a: 0, b: 0 });
    // Reusing an element keeps its reader from rendering again.
    const readersOf = (source: HoldableStore<Pair>) =>
      Array.from({ length: manyWrites }, (_, index) => (
        <p key={index}>
          <PairReader select={selectA} store={source} />
        </p>
      ));
    const before = readersOf(other);
    const after = readersOf(store);
    const { container, rerender } = await renderInAct(before);
    await writeEach((b) => {
      store.set(track({ a: 1, b }));
      rerender([...after.slice(0, b), ...before.slice(b)]);
    });
    expect(container.textContent).toBe("1".repeat(manyWrites));
    expect(await countLive()).toBeLessThanOrEqual(fewSnapshots);
  });

  test("readers that mount at different times skip transitions without keeping an older snapshot", async () => {
    const { countLive, track } = trackedSnapshots();
    const store = createStore<Pair>(track({ a: 1, b: 0 }));
    const readers = Array.from({ length: manyWrites }, (_, index) => (
      <p key={index}>
        <PairReader select={selectA} store={store} />
      </p>
    ));
    const { rerender } = await renderInAct(null);
    await writeEach((b) => {
      store.set(track({ a: 1, b }), { commit: "transition" });
      rerender(readers.slice(0, b));
    });
    expect(await countLive()).toBeLessThanOrEqual(fewSnapshots);
  });

  test("readers that mount hidden at different times keep no older snapshot", async () => {
    const { countLive, track } = trackedSnapshots();
    const store = createStore<Pair>(track({ a: 1, b: 0 }));
    const { container, rerender } = await renderInAct(null);
    await writeEach((b) => {
      store.set(track({ a: 1, b }));
      rerender(
        <Gate mode="hidden">
          {Array.from({ length: b }, (_, index) => (
            <PairReader key={index} select={selectA} store={store} />
          ))}
        </Gate>
      );
    });
    expect(container.textContent).toBe("1".repeat(manyWrites));
    expect(await countLive()).toBeLessThanOrEqual(fewSnapshots);
  });

  test("readers hidden at different times keep neither a snapshot nor the render they were hidden in", async () => {
    const { countLive, track } = trackedSnapshots();
    const frames = createStore(track({ key: "title", n: 0 }));
    const labels = createStore<Record<string, string>>({ title: "label" });
    const Reader = () => {
      const frame = useStoreValue(frames);
      const label = useStoreValue(labels, (all) => all[frame.key]);
      return (
        <span>
          {label} {frame.n}
        </span>
      );
    };
    const { rerender } = await renderInAct(null);
    await writeEach((n) => {
      frames.set(track({ key: "title", n }));
      rerender(
        Array.from({ length: 20 }, (_, index) => (
          <Gate key={index} mode={index < n - 1 ? "hidden" : "visible"}>
            <Reader />
          </Gate>
        ))
      );
    });
    expect(screen.getAllByText(`label ${manyWrites}`)).toHaveLength(20);
    expect(await countLive()).toBeLessThanOrEqual(fewSnapshots);
  });

  test("a reader in a hidden Activity lets old snapshots go too", async () => {
    const { countLive, track } = trackedSnapshots();
    const store = createStore<Pair>(track({ a: 0, b: 0 }));
    const view = (mode: "visible" | "hidden") => (
      <Gate mode={mode}>
        <PairReader store={store} select={selectA} />
      </Gate>
    );
    const { container, rerender } = await renderInAct(view("visible"));
    await actOn(() => rerender(view("hidden")));
    for (let a = 1; a <= manyWrites; a += 1) {
      act(() => store.set(track({ a, b: 0 })));
    }
    expect(container.textContent).toBe(`${manyWrites}`);
    expect(await countLive()).toBeLessThanOrEqual(fewSnapshots);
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

  test("a reader that was hidden from the start is revealed with the writes it missed", async () => {
    const store = createStore<Pair>({ a: 1, b: 1 });
    const commits: unknown[] = [];
    const Reader = ({
      select,
    }: {
      readonly select: (pair: Pair) => number;
    }) => {
      useCommitLog(commits, useStoreValue(store, select));
      return null;
    };
    const view = (
      mode: "visible" | "hidden",
      select: (pair: Pair) => number
    ) => (
      <Gate mode={mode}>
        <Reader select={select} />
      </Gate>
    );
    const { rerender } = await renderInAct(view("hidden", selectA));
    await actOn(() => store.set({ a: 1, b: 2 }));
    await actOn(() => rerender(view("visible", selectB)));
    expect(commits).toEqual([2]);
  });

  test("a hidden reader that switches stores and back is revealed with the writes it missed", async () => {
    const first = createStore<Pair>({ a: 1, b: 1 });
    const second = createStore<Pair>({ a: 5, b: 5 });
    const commits: unknown[] = [];
    const Reader = ({ store }: { readonly store: HoldableStore<Pair> }) => {
      useCommitLog(commits, useStoreValue(store, selectA));
      return null;
    };
    const view = (mode: "visible" | "hidden", store: HoldableStore<Pair>) => (
      <Gate mode={mode}>
        <Reader store={store} />
      </Gate>
    );
    const { rerender } = await renderInAct(view("visible", first));
    await actOn(() => rerender(view("hidden", first)));
    await actOn(() => rerender(view("hidden", second)));
    await actOn(() => first.set({ a: 2, b: 2 }));
    await actOn(() => rerender(view("hidden", first)));
    await actOn(() => rerender(view("visible", first)));
    expect(commits).toEqual([1, 2]);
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

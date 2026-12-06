// The collector protocol: hello, snapshots and patches, per-task commit batching, values, and zero cost unwatched.
import { afterEach, expect, test } from "bun:test";

import {
  createDerivedStore,
  createStore,
  createStores,
  declareStore,
  memberOf,
  storeFamily,
} from "@usespice/core";

import { hookGlobal } from "@/brand";
import { memoryChannelPair } from "@/channel/memory";
import { startCollector } from "@/collector/collector";
import { installDevtoolsHook, uninstallDevtoolsHook } from "@/collector/hub";
import { createPanelClient } from "@/panel/client";
import { isProcessMessage } from "@/protocol";
import type { PanelMessage, ProcessMessage } from "@/protocol";

const setup = ({ label = "test" }: { readonly label?: string } = {}) => {
  const hub = installDevtoolsHook();
  const [processEnd, panelEnd] = memoryChannelPair<
    ProcessMessage,
    PanelMessage
  >();
  const received: ProcessMessage[] = [];
  panelEnd.listen((message) => {
    if (isProcessMessage(message)) {
      received.push(message);
    }
  });
  const tasks: (() => void)[] = [];
  const collector = startCollector({
    channel: processEnd,
    hub,
    ...(label === "" ? {} : { label }),
    schedule: (flush) => tasks.push(flush),
    valueBudget: 200,
  });
  const runTask = () => {
    for (const task of tasks.splice(0)) {
      task();
    }
  };
  const take = () => received.splice(0);
  return { collector, panel: panelEnd, runTask, take, tasks };
};

afterEach(uninstallDevtoolsHook);

// happy-dom starts at about:blank, where pushState has no origin to put a path on.
const startAt = (url: string) => {
  const happyDom: unknown = Reflect.get(window, "happyDOM");
  if (
    typeof happyDom === "object" &&
    happyDom !== null &&
    "setURL" in happyDom &&
    typeof happyDom.setURL === "function"
  ) {
    happyDom.setURL(new URL(url, origin).href);
  }
};
const origin = "http://localhost";

test("an unwatched collector says hello and nothing else, however much the app writes", () => {
  const { panel, take, tasks } = setup();
  const count = createStore(0, { name: "count" });
  expect(take()).toEqual([
    { hookMode: "early", label: "test", protocol: 5, type: "hello" },
  ]);
  for (let index = 1; index <= 100; index += 1) {
    count.set(index);
  }
  createStore("late", { name: "late" });
  expect(tasks).toEqual([]);
  expect(take()).toEqual([]);

  panel.send({ type: "connect" });
  expect(take().map((message) => message.type)).toEqual(["hello"]);
});

test("watching holds commits without creating demand", () => {
  const { panel } = setup();
  let observed = 0;
  createStore(0, {
    name: "lazy",
    onObserved: () => {
      observed += 1;
      return () => {
        observed -= 1;
      };
    },
  });
  panel.send({ measuring: false, type: "watch", watching: true });
  expect(observed).toBe(0);
});

test("watch sends a snapshot of every live target, with registries as graphs", () => {
  const { panel, take } = setup();
  const count = createStore(1, { name: "count" });
  createStore(2, { name: "count" });
  createDerivedStore({ name: "double", read: (get) => get(count) * 2 });
  const settings = declareStore({
    create: () => createStore({ theme: "dark" }, { name: "settings" }),
    dependencies: [],
    name: "settings",
  });
  createStores([settings], {});
  take();

  panel.send({ measuring: false, type: "watch", watching: true });
  const [message] = take();
  expect(message?.type).toBe("snapshot");
  const snapshot = message?.type === "snapshot" ? message.snapshot : null;
  expect(
    snapshot?.stores.map((row) => [row.name, row.family, row.version])
  ).toEqual([
    ["count", "named", 0],
    ["count#2", "named", 0],
    ["double", "derived", null],
    ["settings", "named", 0],
  ]);
  expect(snapshot?.stores[2]).toMatchObject({ recomputes: 0, status: "stale" });
  expect(snapshot?.graphs).toEqual([
    {
      name: expect.stringMatching(/^registry#\d+$/u),
      stores: [
        {
          dependencies: [],
          name: "settings",
          site: expect.stringContaining("collector.test.ts"),
        },
      ],
    },
  ]);
  expect(snapshot?.warnings).toEqual([]);
});

test("commits in one task arrive as one batch with each store's latest version", async () => {
  const { panel, runTask, take } = setup();
  const a = createStore(0, { name: "a" });
  const b = createStore(0, { name: "b" });
  panel.send({ measuring: false, type: "watch", watching: true });
  take();

  a.set(1);
  a.set(2);
  b.set(1, { commit: "transition" });
  // Transitions publish at the end of the microtask; the batch goes out with the task.
  await Promise.resolve();
  expect(take()).toEqual([]);
  runTask();
  const [commits, patch] = take();
  expect(commits).toEqual({
    commits: [
      { kind: "default", name: "a", version: 2 },
      { kind: "transition", name: "b", version: 1 },
    ],
    type: "store-commits",
  });
  expect(
    patch?.type === "snapshot-patch" && patch.patch.stores?.set
  ).toMatchObject([
    { lastCommit: "default", name: "a", version: 2 },
    { lastCommit: "transition", name: "b", version: 1 },
  ]);
});

test("registrations and releases while watching arrive as patches", () => {
  const { panel, runTask, take } = setup();
  panel.send({ measuring: false, type: "watch", watching: true });
  take();

  const temp = createStore(0, { name: "temp", onDispose: () => {} });
  runTask();
  expect(take()).toEqual([
    {
      patch: {
        stores: {
          remove: [],
          set: [
            {
              family: "named",
              lastCommit: null,
              name: "temp",
              status: null,
              subscribers: 0,
              version: 0,
            },
          ],
        },
      },
      type: "snapshot-patch",
    },
  ]);

  temp.dispose();
  runTask();
  expect(take()).toMatchObject([
    { patch: { stores: { remove: ["temp"], set: [] } } },
  ]);
});

test("unwatching detaches: later commits send nothing", () => {
  const { panel, runTask, take, tasks } = setup();
  const count = createStore(0, { name: "count" });
  panel.send({ measuring: false, type: "watch", watching: true });
  count.set(1);
  panel.send({ measuring: false, type: "watch", watching: false });
  runTask();
  take();
  count.set(2);
  expect(tasks).toEqual([]);
  expect(take()).toEqual([]);
});

test("the default label follows the page URL while watched, and a given label stays put", () => {
  startAt("/start");
  const { panel, runTask, take, tasks } = setup({ label: "" });
  const count = createStore(0, { name: "count" });
  expect(take()).toMatchObject([{ label: `${origin}/start`, type: "hello" }]);
  const labels = () =>
    take().flatMap((message) =>
      message.type === "label" ? [message.label] : []
    );

  // Unwatched: navigating sends nothing and listens to nothing.
  history.pushState(null, "", "/notes/a");
  window.dispatchEvent(new PopStateEvent("popstate"));
  expect(tasks).toEqual([]);
  expect(take()).toEqual([]);

  // Watching catches up first, then a navigation's commit carries the new URL.
  panel.send({ measuring: false, type: "watch", watching: true });
  expect(labels()).toEqual([`${origin}/notes/a`]);
  history.pushState(null, "", "/notes/b");
  count.set(1);
  runTask();
  expect(labels()).toEqual([`${origin}/notes/b`]);

  // Back, forward and hash links commit nothing of their own.
  history.pushState(null, "", "/notes/b#body");
  window.dispatchEvent(new HashChangeEvent("hashchange"));
  runTask();
  expect(labels()).toEqual([`${origin}/notes/b#body`]);
  count.set(2);
  runTask();
  expect(labels()).toEqual([]);

  panel.send({ measuring: false, type: "watch", watching: false });
  history.pushState(null, "", "/notes/c");
  window.dispatchEvent(new PopStateEvent("popstate"));
  expect(tasks).toEqual([]);
  expect(take()).toEqual([]);
  uninstallDevtoolsHook();

  const fixed = setup();
  fixed.panel.send({ measuring: false, type: "watch", watching: true });
  history.pushState(null, "", "/notes/d");
  createStore(0, { name: "fixed" }).set(1);
  fixed.runTask();
  expect(fixed.take().filter((message) => message.type === "label")).toEqual(
    []
  );
});

test("a panel shows the label a page navigated to", () => {
  startAt("/start");
  const [processEnd, panelEnd] = memoryChannelPair<
    ProcessMessage,
    PanelMessage
  >();
  const collector = startCollector({
    channel: processEnd,
    hub: installDevtoolsHook(),
    schedule: (flush) => flush(),
  });
  const client = createPanelClient(panelEnd, { refreshMs: 0 });
  expect(client.state.get().connection?.label).toBe(`${origin}/start`);
  history.pushState(null, "", "/notes/a");
  createStore(0, { name: "count" }).set(1);
  expect(client.state.get().connection?.label).toBe(`${origin}/notes/a`);
  client.close();
  collector.stop();
});

test("read-store encodes the value, cuts it at the budget, and reports a missing store", () => {
  const { panel, take } = setup();
  createStore(
    { list: Array.from({ length: 50 }, (_, index) => index) },
    {
      name: "big",
    }
  );
  createStore(new Map([["k", new Set([1])]]), { name: "small" });
  take();

  panel.send({ id: 1, name: "small", type: "read-store" });
  panel.send({ id: 2, name: "big", type: "read-store" });
  panel.send({ id: 3, name: "nope", type: "read-store" });
  const [small, big, missing] = take();
  expect(small).toEqual({
    id: 1,
    name: "small",
    stale: false,
    truncated: false,
    type: "store-value",
    value: {
      "~spice": "map",
      entries: [["k", { "~spice": "set", values: [1] }]],
    },
    version: 0,
  });
  expect(big).toMatchObject({ id: 2, truncated: true, type: "store-value" });
  expect(JSON.stringify(big).length).toBeLessThan(400);
  expect(missing).toEqual({ id: 3, name: "nope", type: "store-missing" });
});

test("a derived store's value is read without recomputing it", () => {
  const { panel, take } = setup();
  const count = createStore(1, { name: "count" });
  const double = createDerivedStore({
    name: "double",
    read: (get) => get(count) * 2,
  });
  double.get();
  count.set(5);
  take();
  panel.send({ id: 1, name: "double", type: "read-store" });
  expect(take()).toEqual([
    {
      id: 1,
      name: "double",
      stale: true,
      truncated: false,
      type: "store-value",
      value: 2,
      version: -1,
    },
  ]);
});

test("measures are recorded only while a panel measures", () => {
  const { collector, panel, runTask, take } = setup();
  const entry = {
    detail: {
      commit: "default",
      kind: "publish",
      listeners: 1,
      store: "a",
      version: 1,
    },
    durationMs: 0.1,
    startMs: 1,
  } as const;
  collector.measures.record(entry);
  panel.send({ measuring: true, type: "watch", watching: true });
  take();
  collector.measures.record(entry);
  runTask();
  expect(take()).toEqual([{ entries: [entry], type: "measures" }]);
});

test("several watching collectors count as no subscribers", () => {
  const first = setup();
  const second = setup();
  const count = createStore(0, { name: "count" });
  const stop = count.subscribe(() => {});
  first.panel.send({ measuring: false, type: "watch", watching: true });
  second.panel.send({ measuring: false, type: "watch", watching: true });
  second.take();
  second.panel.send({ type: "refresh" });
  const [message] = second.take();
  expect(
    message?.type === "snapshot" && message.snapshot.stores[0]?.subscribers
  ).toBe(1);
  stop();
});

test("several watching collectors share one location watch per app", () => {
  const first = setup();
  const second = setup();
  const location = createStore("/a");
  let watches = 0;
  const hook = Reflect.get(globalThis, hookGlobal) as {
    register: (target: unknown) => () => void;
  };
  const release = hook.register({
    currentLocation: () => location.get(),
    kind: "app",
    name: "app",
    watchLocation: (listener: () => void) => {
      watches += 1;
      const stop = location.holdCommits(listener);
      return () => {
        watches -= 1;
        stop();
      };
    },
  });
  first.panel.send({ measuring: false, type: "watch", watching: true });
  second.panel.send({ measuring: false, type: "watch", watching: true });
  expect(watches).toBe(1);
  second.take();
  location.set("/b");
  second.runTask();
  expect(second.take()).toContainEqual(
    expect.objectContaining({ type: "snapshot-patch" })
  );
  first.panel.send({ measuring: false, type: "watch", watching: false });
  expect(watches).toBe(1);
  second.panel.send({ measuring: false, type: "watch", watching: false });
  expect(watches).toBe(0);
  release();
});

/** An app target that reports renders, counting how many watches it has. */
const registerTracingApp = () => {
  const listeners = new Set<(event: unknown) => void>();
  const hook = Reflect.get(globalThis, hookGlobal) as {
    register: (target: unknown) => () => void;
  };
  const release = hook.register({
    budgets: () => ({ "workspace:todos": 16, "workspace:typo": "fast" }),
    currentLocation: () => null,
    kind: "app",
    name: "app",
    watchRenders: (listener: (event: unknown) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  const emit = (event: unknown) => {
    for (const listener of listeners) {
      listener(event);
    }
  };
  return { emit, listeners, release };
};

const render = {
  actualMs: 21,
  baseMs: 18,
  boundary: "todos",
  budgetId: "workspace:todos",
  budgetMs: 16,
  entrypoint: "todos",
  kind: "render",
  link: "workspace:todos",
  overBudget: true,
  phase: "mount",
  slot: "workspace",
  startMs: 100,
} as const;

test("render timings are not watched until a panel watches", () => {
  const { take } = setup();
  const app = registerTracingApp();
  expect(app.listeners.size).toBe(0);
  app.emit(render);
  expect(take().map((message) => message.type)).toEqual(["hello"]);
  app.release();
});

test("watching sends an app's renders once per task, dropping malformed events", () => {
  const { panel, runTask, take } = setup();
  const app = registerTracingApp();
  panel.send({ measuring: false, type: "watch", watching: true });
  const [, snapshot] = take();
  expect(
    snapshot?.type === "snapshot" ? snapshot.snapshot.apps[0] : null
  ).toMatchObject({ budgets: { "workspace:todos": 16 }, tracesRenders: true });
  app.emit({ ...render, extra: "not sent" });
  app.emit({ ...render, actualMs: "slow" });
  // The home view: no entrypoint and no link.
  const subject = {
    boundary: "home",
    budgetId: "home",
    entrypoint: null,
    link: null,
    slot: render.slot,
  };
  app.emit({
    ...subject,
    atMs: 130,
    durationMs: 30,
    id: 1,
    kind: "fallback-dismissed",
  });
  app.emit({ atMs: 130, durationMs: 30, id: 2, kind: "fallback-dismissed" });
  expect(take()).toEqual([]);
  runTask();
  expect(take()).toEqual([
    {
      app: "app",
      events: [
        render,
        {
          ...subject,
          atMs: 130,
          budgetMs: null,
          durationMs: 30,
          id: 1,
          kind: "fallback-dismissed",
          overBudget: false,
        },
      ],
      type: "renders",
    },
  ]);
  panel.send({ measuring: false, type: "watch", watching: false });
  expect(app.listeners.size).toBe(0);
  app.release();
});

test("several watching collectors share one render watch per app", () => {
  const first = setup();
  const second = setup();
  const app = registerTracingApp();
  first.panel.send({ measuring: false, type: "watch", watching: true });
  second.panel.send({ measuring: false, type: "watch", watching: true });
  expect(app.listeners.size).toBe(1);
  first.take();
  second.take();
  app.emit(render);
  first.runTask();
  second.runTask();
  expect(first.take()).toHaveLength(1);
  expect(second.take()).toHaveLength(1);
  app.release();
});

test("an app whose render watch throws is skipped with a warning, and its location watch released", () => {
  const { panel, take } = setup();
  let locationWatches = 0;
  const hook = Reflect.get(globalThis, hookGlobal) as {
    register: (target: unknown) => () => void;
  };
  const release = hook.register({
    currentLocation: () => null,
    kind: "app",
    name: "broken",
    watchLocation: () => {
      locationWatches += 1;
      return () => {
        locationWatches -= 1;
      };
    },
    watchRenders: () => {
      throw new Error("not ready");
    },
  });
  createStore(0, { name: "count" });
  panel.send({ measuring: false, type: "watch", watching: true });
  const snapshot = take().find((message) => message.type === "snapshot");
  expect(snapshot?.type === "snapshot" && snapshot.snapshot).toMatchObject({
    stores: [{ name: "count" }],
    warnings: ['Devtools could not watch app "broken": not ready'],
  });
  expect(locationWatches).toBe(0);
  release();
});

test("navigate reports a navigation app's outcome: presented, dropped, or text it cannot parse", async () => {
  const { panel, take } = setup();
  const outcomes: Record<string, unknown> = {
    "workspace:view:todos": "presented",
    "workspace:view:slow": "dropped",
  };
  const hook = Reflect.get(globalThis, hookGlobal) as {
    register: (target: unknown) => () => void;
  };
  const release = hook.register({
    currentLocation: () => null,
    kind: "app",
    name: "app",
    openLocation: (text: string) =>
      text in outcomes
        ? Promise.resolve(outcomes[text])
        : { ok: false, reason: "grammar" },
  });
  const navigate = async (id: number, location: string) => {
    panel.send({ app: "app", id, location, type: "navigate" });
    await Promise.resolve();
    await Promise.resolve();
    return take().find((message) => message.type === "navigate-result");
  };
  expect(await navigate(1, "workspace:view:todos")).toMatchObject({
    error: null,
    ok: true,
  });
  expect(await navigate(2, "workspace:view:slow")).toMatchObject({
    ok: false,
  });
  expect(await navigate(3, "nowhere")).toMatchObject({
    error: '"nowhere" is not a location this app can open (grammar)',
    ok: false,
  });
  release();
});

test("a store holding a family reports its members", () => {
  const { panel, take } = setup();
  const parent = createStore(
    storeFamily({
      create: ({ text }) => createStore(0, { name: `rows:${text}` }),
    }),
    { name: "rows" }
  );
  memberOf(parent, "a");
  panel.send({ measuring: false, type: "watch", watching: true });
  const snapshot = take().find((message) => message.type === "snapshot");
  expect(snapshot?.type === "snapshot" && snapshot.snapshot.families).toEqual([
    { members: [{ key: "a", name: "rows:a" }], name: "rows" },
  ]);
});

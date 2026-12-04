// Render tracing in happy-dom: what views report, budgets, devtools, and a host's trace session.
import { afterEach, expect, test } from "bun:test";

import { act, render } from "@testing-library/react";
import { createStore, DEVTOOLS_HOOK_GLOBAL } from "@usespice/core";
import type { AppTarget, DevtoolsTarget, RenderEvent } from "@usespice/core";
import { type } from "arktype";
import { use } from "react";

import { createSpiceApp } from "@/app";
import type { SpiceAppOptions } from "@/app";
import {
  OVER_BUDGET_MEASURE,
  RENDER_TRACE_MESSAGE,
  RENDER_TRACE_SESSION,
} from "@/brand";
import { defineEntrypoint } from "@/entrypoints/declaration";
import { Spice } from "@/react/root";
import { internalsOf } from "@/runtime/internals";
import { RenderTraceSessionError } from "@/tracing/session";
import type { RenderSink } from "@/tracing/types";

const settle = (): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, 0);
  return promise;
};

const chat = defineEntrypoint<{ readonly id: string }>({
  params: { "~standard": type({ id: "string" })["~standard"] },
});
/** Renders for at least `ms`, so budgets have something to measure. */
const busy = (ms: number) => {
  const until = performance.now() + ms;
  while (performance.now() < until) {
    // Spinning on purpose.
  }
};
// What the "waits" chat suspends on until a test lets it render.
let gate = Promise.withResolvers<undefined>();
const ChatView = ({ params }: { readonly params: { readonly id: string } }) => {
  if (params.id === "waits") {
    use(gate.promise);
  }
  busy(params.id === "slow" ? 5 : 0);
  return <p>chat {params.id}</p>;
};
const Loading = () => <p>loading</p>;

const appOf = (
  options: Pick<SpiceAppOptions<object, never>, "budgets" | "tracing"> = {}
) =>
  createSpiceApp(
    [
      {
        module: { default: chat },
        path: "/features/chat/workspace/entrypoint.ts",
      },
      {
        module: () => Promise.resolve({ default: ChatView }),
        path: "/features/chat/workspace/view.tsx",
      },
      {
        module: { default: Loading },
        path: "/features/chat/workspace/loading.tsx",
      },
    ],
    {
      ...options,
      navigation: {
        facts: createStore({}, { name: "facts" }),
        onEntrypointError: (): undefined => undefined,
      },
    }
  );

const collect = () => {
  const events: RenderEvent[] = [];
  const sink: RenderSink = { record: (event) => events.push(event) };
  return { events, sink };
};

const show = async (app: ReturnType<typeof appOf>, id: string) => {
  await act(async () => {
    await app.runtime.actions.open(chat.link({ id }));
    await settle();
  });
};

const mount = async (app: ReturnType<typeof appOf>) => {
  await act(async () => {
    render(
      <Spice.Root app={app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    await settle();
  });
};

afterEach(() => {
  Reflect.deleteProperty(globalThis, RENDER_TRACE_SESSION);
  Reflect.deleteProperty(globalThis, DEVTOOLS_HOOK_GLOBAL);
  performance.clearMeasures();
});

test("a view reports its loading wait, its render and the app's first presentation", async () => {
  gate = Promise.withResolvers<undefined>();
  const { events, sink } = collect();
  const app = appOf({ tracing: sink });
  expect(await app.tracing).toBe(sink);
  await mount(app);
  await show(app, "waits");
  expect(events.map((event) => event.kind)).toEqual(["fallback-shown"]);
  await act(async () => {
    gate.resolve(undefined);
    await settle();
  });
  // The fallback leaves in the commit's mutations; the profiler reports after the commit's layout effects.
  const kinds = events.map((event) => event.kind);
  expect(kinds).toEqual([
    "fallback-shown",
    "fallback-dismissed",
    "render",
    "first-presented",
  ]);
  const [shown, dismissed, rendered] = events;
  expect(shown).toMatchObject({
    boundary: "view:chat",
    budgetId: "workspace:chat",
    entrypoint: "view:chat",
    link: 'workspace:view:chat?{"id":"waits"}',
    slot: "workspace",
  });
  expect(rendered).toMatchObject({ boundary: "view:chat", phase: "mount" });
  expect(dismissed).toMatchObject({
    budgetMs: null,
    id: shown?.kind === "fallback-shown" ? shown.id : -1,
    overBudget: false,
  });
});

test("a view that leaves the screen reports it, and only the first presentation counts", async () => {
  const { events, sink } = collect();
  const app = appOf({ tracing: sink });
  await mount(app);
  await show(app, "a");
  await show(app, "b");
  const left = events.filter((event) => event.kind === "view-dismissed");
  expect(left.map((event) => event.link)).toContain(
    events.find((event) => event.kind === "first-presented")?.link ?? "missing"
  );
  expect(
    events.filter((event) => event.kind === "first-presented")
  ).toHaveLength(1);
});

test("budgets flag slow renders and put them on the performance timeline", async () => {
  const { events, sink } = collect();
  const app = appOf({ budgets: { "workspace:chat": 2 }, tracing: sink });
  await mount(app);
  await show(app, "slow");
  const slow = events.find((event) => event.kind === "render");
  expect(slow).toMatchObject({ budgetMs: 2, overBudget: true });
  expect(
    performance.getEntriesByName(
      `${OVER_BUDGET_MEASURE}workspace:chat`,
      "measure"
    )
  ).not.toHaveLength(0);
});

test("with no sink, budgets or watchers, views build nothing", async () => {
  const app = appOf();
  expect(await app.tracing).toBeNull();
  expect(internalsOf(app.runtime).renders.active).toBe(false);
});

test("devtools watch renders and read the budgets", async () => {
  const apps: AppTarget[] = [];
  Object.assign(globalThis, {
    [DEVTOOLS_HOOK_GLOBAL]: {
      register: (target: DevtoolsTarget) => {
        if (target.kind === "app") {
          apps.push(target);
        }
        return (): undefined => undefined;
      },
      version: 1,
    },
  });
  const app = appOf({ budgets: { "workspace:chat": 50 } });
  const [target] = apps;
  expect(target?.budgets?.()).toEqual({ "workspace:chat": 50 });
  const watched: RenderEvent[] = [];
  const unwatch = target?.watchRenders?.((event) => watched.push(event));
  await mount(app);
  await show(app, "a");
  unwatch?.();
  expect(watched.some((event) => event.kind === "render")).toBe(true);
});

test("a host's trace session gets the app's events, including those before its sink loaded", async () => {
  const channel = new MessageChannel();
  const messages: unknown[] = [];
  const { promise: received, resolve } = Promise.withResolvers<undefined>();
  channel.port2.addEventListener(
    "message",
    (message: MessageEvent<unknown>) => {
      messages.push(message.data);
      resolve(undefined);
    }
  );
  channel.port2.start();
  Object.assign(globalThis, {
    [RENDER_TRACE_SESSION]: { port: channel.port1, sampleRate: 1 },
  });
  const app = appOf();
  await mount(app);
  await show(app, "a");
  expect(await app.tracing).not.toBeNull();
  await received;
  channel.port1.close();
  expect(messages[0]).toMatchObject({ type: RENDER_TRACE_MESSAGE });
  const [first] = messages;
  const events =
    typeof first === "object" &&
    first !== null &&
    "events" in first &&
    Array.isArray(first.events)
      ? first.events
      : [];
  expect(events.length).toBeGreaterThan(0);
});

test("a session record without a sample rate rejects the app's tracing and traces nothing", async () => {
  Object.assign(globalThis, {
    [RENDER_TRACE_SESSION]: { port: new MessageChannel().port1 },
  });
  const app = appOf();
  await expect(app.tracing).rejects.toThrow(
    new RenderTraceSessionError("is not a sampled session")
  );
  await settle();
  expect(internalsOf(app.runtime).renders.active).toBe(false);
});

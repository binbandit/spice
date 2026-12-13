import { describe, expect, test } from "bun:test";

import { type } from "arktype";
import { use } from "react";

import type { RpcTrace, TileTrace, ViewProps } from "@/impl/navigation-types";
import { deferred } from "@/support/async";
import { brand } from "@/support/brand";
import { entrypoint, paramsSchema } from "@/support/catalog";
import { timerClock } from "@/support/clock";
import { impl } from "@/support/harness";
import { navigation } from "@/support/navigation";
import { actOn, renderInAct } from "@/support/render";
import { required } from "@/support/required";

const {
  Spice,
  createSpiceApp,
  createTileTraceSink,
  createRpcMeasureTap,
  installRenderTraceHookStub,
  locationText,
} = navigation;

const Grid = ({
  params,
}: ViewProps<{ readonly tilesetId: string }, undefined>) => {
  const row = impl.react.useStoreValue(
    navigation.useNavigationRuntime().tilesets.row(params.tilesetId)
  );
  const panes = row === null ? [] : navigation.listTilePanes(row.layout.panes);
  return panes.flatMap((pane) =>
    pane.tabs.map((link, index) => (
      <Spice.Tile
        key={locationText(link)}
        link={link}
        active={pane.active === index}
      />
    ))
  );
};

const tracedTiles = async (
  tileActivations?: boolean,
  requestFrame: ((callback: FrameRequestCallback) => void) | null = null
) => {
  const gate = deferred<undefined>();
  const traces: TileTrace[] = [];
  const Tile = ({ params }: ViewProps<{ readonly id: string }, undefined>) => {
    if (params.id === "slow") {
      use(gate.promise);
    }
    return <p>{params.id}</p>;
  };
  const tab = entrypoint<{ readonly id: string }>(
    "/features/tab/workspace",
    {
      params: paramsSchema(type({ id: "string" })),
      tileset: true,
    },
    { view: Tile, loading: () => <p>waiting</p> }
  );
  const grid = entrypoint<{ readonly tilesetId: string }>(
    "/features/grid/workspace",
    {
      params: paramsSchema(type({ tilesetId: "string" })),
      tileset: "route",
    },
    { view: Grid }
  );
  const overlay = entrypoint("/features/note/overlay");
  const app = createSpiceApp(
    [...tab.modules, ...grid.modules, ...overlay.modules],
    {
      navigation: {
        facts: impl.core.createStore({}),
        onEntrypointError: ({ error }) => {
          throw error;
        },
      },
      tracing: createTileTraceSink({
        onTrace: (trace) => traces.push(trace),
        requestFrame,
        ...(tileActivations === undefined ? {} : { tileActivations }),
      }),
    }
  );
  const { actions } = app.runtime;
  const link = (id: string) => tab.declaration.link({ id });
  await renderInAct(
    <Spice.Root app={app}>
      <Spice.Workspace />
      <Spice.Overlay />
    </Spice.Root>
  );
  await actOn(() =>
    actions.createTilesetAt(
      grid.declaration.link({ tilesetId: "row" }),
      link("one")
    )
  );
  const open = (id: string) => actOn(() => actions.open(link(id)));
  return {
    actions,
    gate,
    link,
    open,
    overlay: overlay.declaration.link(),
    traces,
  };
};

describe("tile attribution", () => {
  test("a suspended open waits for its exact boundary, ignoring other commits, and falls back to commit time without RAF", async () => {
    const { actions, gate, link, open, overlay, traces } = await tracedTiles();
    traces.length = 0;
    await open("slow");
    await actOn(() => actions.open(overlay));
    expect(traces).toEqual([]);
    await actOn(() => gate.resolve(undefined));
    expect(traces).toHaveLength(1);
    expect(traces[0]).toMatchObject({
      kind: "open",
      link: locationText(link("slow")),
      boundary: `view:tab#${locationText(link("slow"))}`,
      tilesetId: "row",
    });
    expect(traces[0]?.presentedMs).toBe(traces[0]?.commitMs);
  });

  test.each([undefined, false, true])(
    "kept views only report activation when enabled (%p)",
    async (enabled) => {
      const { actions, link, open, traces } = await tracedTiles(enabled);
      traces.length = 0;
      await open("two");
      await actOn(() => actions.activateTab("p1", 0));
      expect(traces.map(({ kind, link: text }) => [kind, text])).toEqual([
        ["open", locationText(link("two")) ?? ""],
        ...(enabled ? [["activate", locationText(link("one")) ?? ""]] : []),
      ]);
    }
  );

  test("the next animation frame stamps presentation once", async () => {
    const callbacks: FrameRequestCallback[] = [];
    const { open, traces } = await tracedTiles(true, (callback) =>
      callbacks.push(callback)
    );
    callbacks.length = 0;
    await open("two");
    expect(traces).toEqual([]);
    expect(callbacks).toHaveLength(1);
    callbacks[0]?.(12345);
    expect(traces[0]?.presentedMs).toBe(12345);
  });
});

describe("RPC measures", () => {
  test("the tap reads no clock when idle, records only timing fields and counts excess calls per trace", () => {
    const clock = timerClock();
    const traces: RpcTrace[] = [];
    let reads = 0;
    const tap = createRpcMeasureTap({
      clock: {
        ...clock,
        monotonicNow: () => {
          reads += 1;
          return clock.monotonicNow();
        },
      },
      quietMs: 10,
      onTrace: (trace) => traces.push(trace),
    });
    expect(tap.active).toBe(false);
    tap.now();
    expect(reads).toBe(0);
    tap.start();
    expect(tap.active).toBe(true);
    clock.advance(9);
    const detail = {
      kind: "rpc",
      edge: "files",
      method: "read",
      ok: false,
      failureCode: "missing",
      args: ["private"],
      result: "private",
      stack: "private",
      payload: "private",
    } as const;
    const entry = { startMs: 2, durationMs: 7, detail, stack: "private" };
    for (let index = 0; index < 65; index += 1) {
      tap.record(entry);
    }
    clock.advance(1);
    expect(tap.active).toBe(false);
    expect(traces[0]?.rpc).toHaveLength(64);
    expect(traces[0]?.rpc[0]).toEqual({
      edge: "files",
      method: "read",
      ok: false,
      failureCode: "missing",
      startMs: 2,
      durationMs: 7,
    });
    expect(traces[0]?.dropped).toBe(1);
    tap.record(entry);
    tap.start();
    clock.advance(9);
    tap.touch();
    clock.advance(1);
    expect(tap.active).toBe(true);
    tap.finish();
    expect(traces[1]).toMatchObject({ rpc: [], dropped: 0 });
    expect(clock.pending()).toBe(0);
  });
});

describe("early render hook", () => {
  const session = Symbol.for(
    required(brand.renderTraceSession, "brand.renderTraceSession")
  );
  const marker = Symbol.for(navigation.renderTraceHookStubKey);
  test("installs a fiber hook before React loads and preserves an existing hook", () => {
    const host: Record<PropertyKey, unknown> = {};
    installRenderTraceHookStub(host, 0.5);
    expect(host[session]).toEqual({ sampleRate: 0.5 });
    expect(Object.isFrozen(host[session])).toBe(true);
    const hook = host.__REACT_DEVTOOLS_GLOBAL_HOOK__;
    expect(hook).toMatchObject({
      supportsFiber: true,
      [marker]: true,
      renderers: expect.any(Map),
      inject: expect.any(Function),
      onScheduleFiberRoot: expect.any(Function),
      onCommitFiberRoot: expect.any(Function),
      onCommitFiberUnmount: expect.any(Function),
    });
    const real = { supportsFiber: true };
    host.__REACT_DEVTOOLS_GLOBAL_HOOK__ = real;
    installRenderTraceHookStub(host, 1);
    expect(host.__REACT_DEVTOOLS_GLOBAL_HOOK__).toBe(real);
  });

  test.each([0, -1, Number.NaN, 1.1, Number.POSITIVE_INFINITY])(
    "invalid rate %p never mutates the host",
    (rate) => {
      const host = {};
      expect(() => installRenderTraceHookStub(host, rate)).toThrow(TypeError);
      expect(Reflect.ownKeys(host)).toEqual([]);
    }
  );
});

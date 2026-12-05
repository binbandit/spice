// Render tracing: an app's tracing sink hears each view and layout `<Profiler>` render under its boundary, loading
// fallbacks shown and dismissed, views dismissed, and the first presentation; without a `tracing` option a session
// record on globalThis composes one (original `createDuneApp` tracing, its view host's profilers and the lazy
// render-trace session module).

import { afterEach, describe, expect, test } from "bun:test";

import { type } from "arktype";
import type { ReactNode } from "react";

import type {
  CatalogModule,
  RenderTraceEvent,
  ViewProps,
} from "@/impl/navigation-types";
import { deferred } from "@/support/async";
import { brand } from "@/support/brand";
import { entrypointModules, paramsSchema } from "@/support/catalog";
import { impl } from "@/support/harness";
import { navigation } from "@/support/navigation";
import { actOn, renderInAct } from "@/support/render";
import { required } from "@/support/required";

const { Spice, createSpiceApp, defineEntrypoint } = navigation;
const traceRenders = required(
  navigation.traceRenders,
  "navigation.traceRenders"
);

const Loading = () => <p>loading</p>;
const DocView = () => <p>doc</p>;
const OtherView = () => <p>other</p>;
const OverlayView = () => <p>overlay</p>;
const Home = () => <p>home</p>;
const Layout = ({ children }: { readonly children?: ReactNode }) => (
  <section>{children}</section>
);
const TileView = ({
  params,
}: ViewProps<{ readonly id: string }, undefined>) => <p>tile {params.id}</p>;

const navigationOptions = () => ({
  facts: impl.core.createStore({}),
  onEntrypointError: (error: unknown) => {
    throw new Error("unexpected entrypoint error", { cause: error });
  },
});

/** An app over `modules` whose tracing sink records every event. */
const tracedApp = (modules: readonly CatalogModule[]) => {
  const events: RenderTraceEvent[] = [];
  const tracing = traceRenders((event) => events.push(event));
  const app = createSpiceApp(modules, {
    navigation: navigationOptions(),
    tracing,
  });
  /** The events since the last call. */
  const take = () => events.splice(0);
  return { actions: app.runtime.actions, app, take, tracing };
};

const kinds = (events: readonly RenderTraceEvent[]) =>
  events.map((event) => event.kind);
const boundariesOf = (
  events: readonly RenderTraceEvent[],
  kind: RenderTraceEvent["kind"]
) =>
  events.flatMap((event) =>
    event.kind === kind && "boundary" in event ? [event.boundary] : []
  );

const doc = defineEntrypoint();
const other = defineEntrypoint();
const overlay = defineEntrypoint();
const slotModules = [
  ...entrypointModules("/features/doc/workspace", doc as never, {
    layout: Layout as never,
    view: DocView,
  }),
  ...entrypointModules("/features/other/workspace", other as never, {
    view: OtherView,
  }),
  ...entrypointModules("/features/note/overlay", overlay as never, {
    view: OverlayView,
  }),
];

const renderSlots = (harness: ReturnType<typeof tracedApp>) =>
  renderInAct(
    <Spice.Root app={harness.app}>
      <Spice.Overlay />
      <Spice.Workspace />
    </Spice.Root>
  );

describe("profiled boundaries", () => {
  test("views report renders under their entrypoint id and layouts under layout:<id>", async () => {
    const harness = tracedApp(slotModules);
    await renderSlots(harness);
    expect(harness.take()).toEqual([]);
    await actOn(() => harness.actions.open(overlay.link()));
    expect(boundariesOf(harness.take(), "render")).toEqual(["overlay:note"]);
    await actOn(() => harness.actions.open(doc.link()));
    expect(boundariesOf(harness.take(), "render").toSorted()).toEqual([
      "layout:view:doc",
      "view:doc",
    ]);
  });

  test("a view that leaves its slot reports view-dismissed, with its layout", async () => {
    const harness = tracedApp(slotModules);
    await renderSlots(harness);
    await actOn(() => harness.actions.open(doc.link()));
    harness.take();
    await actOn(() => harness.actions.open(other.link()));
    const events = harness.take();
    expect(boundariesOf(events, "view-dismissed").toSorted()).toEqual([
      "layout:view:doc",
      "view:doc",
    ]);
    expect(boundariesOf(events, "render")).toEqual(["view:other"]);
  });

  test("first-presented comes once, with the first workspace commit; overlays do not count", async () => {
    const harness = tracedApp(slotModules);
    await renderSlots(harness);
    await actOn(() => harness.actions.open(overlay.link()));
    expect(kinds(harness.take())).not.toContain("first-presented");
    await actOn(() => harness.actions.open(doc.link()));
    expect(
      kinds(harness.take()).filter((kind) => kind === "first-presented")
    ).toHaveLength(1);
    await actOn(() => harness.actions.open(other.link()));
    expect(kinds(harness.take())).not.toContain("first-presented");
  });

  test("the home view reports as home, presents first, and is dismissed when the workspace opens", async () => {
    const harness = tracedApp(slotModules);
    await renderInAct(
      <Spice.Root app={harness.app} home={Home}>
        <Spice.Workspace />
      </Spice.Root>
    );
    expect(harness.take()).toEqual([
      { boundary: "home", kind: "render" },
      { kind: "first-presented" },
    ]);
    await actOn(() => harness.actions.open(other.link()));
    expect(harness.take()).toEqual([
      { boundary: "home", kind: "view-dismissed" },
      { boundary: "view:other", kind: "render" },
    ]);
  });

  test("a view inside Spice.Tile reports under <id>#<tile identity>, one per tile; hiding the tile dismisses it", async () => {
    const tile = defineEntrypoint<{ readonly id: string }>({
      params: paramsSchema(type({ id: "string" })),
      tileset: true,
    });
    const harness = tracedApp(
      entrypointModules("/features/doc/workspace", tile as never, {
        view: TileView as never,
      })
    );
    const links = ["a", "b"].map((id) => tile.link({ id }));
    const Tiles = ({ hidden }: { readonly hidden?: string }) => (
      <>
        {links.map((link) => (
          <Spice.Tile
            active={link.params.id !== hidden}
            key={link.params.id}
            link={link}
          />
        ))}
      </>
    );
    const { rerender } = await renderInAct(
      <Spice.Root app={harness.app}>
        <Tiles />
      </Spice.Root>
    );
    const rendered = boundariesOf(harness.take(), "render");
    expect(rendered).toHaveLength(2);
    expect(new Set(rendered).size).toBe(2);
    for (const boundary of rendered) {
      expect(boundary.startsWith("view:doc#")).toBe(true);
    }
    await actOn(() =>
      rerender(
        <Spice.Root app={harness.app}>
          <Tiles hidden="a" />
        </Spice.Root>
      )
    );
    expect(harness.take()).toEqual([
      { boundary: rendered[0] ?? "", kind: "view-dismissed" },
    ]);
  });
});

/** A traced app whose workspace index view loads when the test resolves `chunk`. */
const indexWith = (options: { readonly loading?: () => ReactNode }) => {
  const chunk = deferred<unknown>();
  const index = defineEntrypoint({ index: true });
  const harness = tracedApp(
    entrypointModules("/features/start/workspace", index as never, {
      ...options,
      loadView: () => chunk.promise,
    })
  );
  return { chunk, harness };
};

describe("loading fallbacks", () => {
  test("a loading view is stamped shown with its boundary and entrypoint, and dismissed when the view commits", async () => {
    const { chunk, harness } = indexWith({ loading: Loading });
    await renderInAct(
      <Spice.Root app={harness.app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    expect(harness.take()).toEqual([
      {
        boundary: "view:start",
        entrypoint: "view:start",
        kind: "fallback-shown",
      },
    ]);
    await actOn(() => chunk.resolve({ default: DocView }));
    const events = harness.take();
    expect(kinds(events).filter((kind) => kind !== "first-presented")).toEqual([
      "fallback-dismissed",
      "render",
    ]);
    expect(events).toContainEqual({
      boundary: "view:start",
      kind: "fallback-dismissed",
    });
    expect(events).toContainEqual({ kind: "first-presented" });
  });

  test("without a loading view nothing is stamped while the view loads", async () => {
    const { chunk, harness } = indexWith({});
    await renderInAct(
      <Spice.Root app={harness.app}>
        <Spice.Workspace />
      </Spice.Root>
    );
    expect(harness.take()).toEqual([]);
    await actOn(() => chunk.resolve({ default: DocView }));
    expect(kinds(harness.take()).toSorted()).toEqual([
      "first-presented",
      "render",
    ]);
  });
});

const untracedApp = () =>
  createSpiceApp(slotModules, { navigation: navigationOptions() });

describe("app tracing", () => {
  const sessionKey = Symbol.for(
    required(brand.renderTraceSession, "brand.renderTraceSession")
  );
  const hookName = "__REACT_DEVTOOLS_GLOBAL_HOOK__";
  // Composing a session sink may install a React DevTools hook and preload links; each test puts them back.
  const before = {
    hook: Object.getOwnPropertyDescriptor(globalThis, hookName),
    links: new Set(document.head.querySelectorAll("link")),
  };
  afterEach(() => {
    Reflect.deleteProperty(globalThis, sessionKey);
    Reflect.deleteProperty(globalThis, hookName);
    if (before.hook !== undefined) {
      Object.defineProperty(globalThis, hookName, before.hook);
    }
    for (const link of document.head.querySelectorAll("link")) {
      if (!before.links.has(link)) {
        link.remove();
      }
    }
  });

  const setSession = (record: unknown) => {
    Reflect.set(globalThis, sessionKey, record);
  };

  test("app.tracing is the tracing option once attached, and null without one or a session record", async () => {
    const harness = tracedApp(slotModules);
    expect(await harness.app.tracing).toBe(harness.tracing);
    expect(await untracedApp().tracing).toBeNull();
  });

  test("a sampled session record on globalThis composes a sink when the app has no tracing option", async () => {
    setSession({ sampleRate: 1 });
    const tracing = await untracedApp().tracing;
    expect(typeof tracing).toBe("object");
    expect(tracing).not.toBeNull();
  });

  test.each([{}, { sampleRate: 0 }, { sampleRate: 2 }, null])(
    "a session record without a sample rate in (0, 1] rejects app.tracing: %p",
    async (record) => {
      setSession(record);
      const { tracing } = untracedApp();
      await expect(tracing).rejects.toThrow(
        new TypeError(
          "The render trace session record is not a sampled session"
        )
      );
    }
  );

  test("a tracing option wins over a session record", async () => {
    setSession({ sampleRate: 2 });
    const harness = tracedApp(slotModules);
    expect(await harness.app.tracing).toBe(harness.tracing);
  });
});

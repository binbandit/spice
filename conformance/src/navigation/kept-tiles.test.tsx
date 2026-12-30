// Tiles a tileset route renders from its row: the slot's keep policy holds hidden tiles mounted up to `max` and for
// `idleMs`, `useMountedTiles` lists them, and a leave guard inside a hidden tile is not asked.

import { describe, expect, test } from "bun:test";

import { fireEvent, screen } from "@testing-library/react";
import { type } from "arktype";
import { useState } from "react";

import type { Panes, ViewProps } from "@/impl/navigation-types";
import { flushMicrotasks } from "@/support/async";
import { entrypointModules, paramsSchema } from "@/support/catalog";
import { timerClock } from "@/support/clock";
import { impl } from "@/support/harness";
import { navigation } from "@/support/navigation";
import { actOn, renderInAct } from "@/support/render";

const {
  Spice,
  createSpiceApp,
  declareSurfaces,
  defineEntrypoint,
  listTilePanes,
  locationText,
  useLeaveGuard,
  useMountedTiles,
  useNavigationRuntime,
} = navigation;
const { useStoreValue } = impl.react;

/** Tabs whose id starts with "g" hold a leave guard that answers `guards.allow` and records being asked. */
const guards = { allow: true, asked: [] as string[] };

const TabView = ({ params }: ViewProps<{ readonly id: string }, undefined>) => {
  const [count, setCount] = useState(0);
  useLeaveGuard({
    active: params.id.startsWith("g"),
    confirm: () => {
      guards.asked.push(params.id);
      return guards.allow;
    },
  });
  return (
    <button onClick={() => setCount(count + 1)} type="button">
      tab {params.id} {count}
    </button>
  );
};

const doc = defineEntrypoint<{ readonly id: string }>({
  params: paramsSchema(type({ id: "string" })),
  tileset: true,
});
const grid = defineEntrypoint<{ readonly tilesetId: string }>({
  params: paramsSchema(type({ tilesetId: "string" })),
  tileset: { reopen: { existing: "activate", max: 2 }, role: "route" },
});
const tab = (id: string) => doc.link({ id });
const idOf = (key: string) =>
  ["a", "b", "c", "g"].find((id) => locationText(tab(id)) === key) ?? key;

/** The route's view: every tab of its row as an `Spice.Tile`, active when it is its pane's active tab. */
const Grid = ({
  params,
}: ViewProps<{ readonly tilesetId: string }, undefined>) => {
  const row = useStoreValue(
    useNavigationRuntime().tilesets.row(params.tilesetId)
  );
  const mounted = useMountedTiles("workspace");
  const panes = row === null ? [] : listTilePanes(row.layout.panes);
  return (
    <>
      <p data-testid="mounted">{mounted.map(idOf).join(",")}</p>
      {panes.flatMap((pane) =>
        pane.tabs.map((link, index) => (
          <Spice.Tile
            active={index === pane.active}
            key={locationText(link)}
            link={link}
          />
        ))
      )}
    </>
  );
};

/** Runs a tile action or a clock move and lets React commit it. */
const step = (run: () => void) =>
  actOn(async () => {
    run();
    await flushMicrotasks();
  });
const mounted = () => screen.getByTestId("mounted").textContent;

/** An app whose workspace keeps one hidden tile for a second, showing a tileset of the tabs `ids` (active `active`). */
const keptTiles = async (
  ids: readonly string[],
  active = 0,
  extra: ReturnType<typeof entrypointModules> = []
) => {
  const clock = timerClock();
  const app = createSpiceApp(
    [
      ...extra,
      ...entrypointModules("/features/doc/workspace", doc as never, {
        view: TabView as never,
      }),
      ...entrypointModules("/features/grid/workspace", grid as never, {
        view: Grid as never,
      }),
    ],
    {
      clock,
      navigation: {
        facts: impl.core.createStore({}),
        onEntrypointError: (error) => {
          throw new Error("unexpected entrypoint error", { cause: error });
        },
      },
      surfaces: declareSurfaces(
        {},
        { keep: { workspace: { idleMs: 1000, max: 1 } } }
      ),
    }
  );
  await renderInAct(
    <Spice.Root app={app}>
      <Spice.Workspace />
    </Spice.Root>
  );
  // Discovery binds `doc`, so its links exist only once the app is created.
  const tabs = ids.map(tab);
  const panes: Panes = { active, id: "p1", kind: "pane", tabs, window: "main" };
  let tilesetId = "";
  await actOn(async () => {
    tilesetId =
      app.runtime.actions.createTileset(tabs[0] ?? tab("a"), panes) ?? "";
    await flushMicrotasks();
  });
  const scoped = app.runtime.actions.tileset(tilesetId);
  const tabIds = () =>
    listTilePanes(
      app.runtime.tilesets.row(tilesetId).get()?.layout.panes ?? panes
    ).flatMap((pane) =>
      pane.tabs.map((link) => (link.params as { readonly id: string }).id)
    );
  return { actions: app.runtime.actions, clock, scoped, tabIds };
};

/** Whether a hidden `<Activity>` hides the element (it sets display: none on the subtree's top nodes). */
const isHidden = (element: HTMLElement) =>
  element.closest('[style*="display: none"]') !== null;

describe("kept tiles", () => {
  test("an intercepted open reports a guard veto as dropped", async () => {
    const { actions, tabIds } = await keptTiles(["g"]);
    guards.allow = false;
    const outcomes: string[] = [];
    await actOn(() =>
      actions.open(tab("b")).then((outcome) => outcomes.push(outcome))
    );
    expect(outcomes).toEqual(["dropped"]);
    expect(tabIds()).toEqual(["g"]);
  });

  test("vetoed tab and pane closes leave reopen memory untouched", async () => {
    const { actions, scoped, tabIds } = await keptTiles(["g", "b"]);
    guards.allow = false;
    await step(() => scoped.closeTab("p1", 0, { history: "push" }));
    await step(() => scoped.closePane("p1", { history: "push" }));
    expect(tabIds()).toEqual(["g", "b"]);
    expect(actions.reopenClosedTab()).toBe(false);
  });

  test("35. keep { max, idleMs } holds hidden tiles mounted with their state, evicts past max and drops them when idle", async () => {
    const { clock, scoped } = await keptTiles(["a", "b", "c"]);
    expect(mounted()).toBe("a");
    await actOn(() => fireEvent.click(screen.getByText("tab a 0")));

    await step(() => scoped.activateTab("p1", 1));
    expect(mounted()).toBe("b,a");
    expect(isHidden(screen.getByText("tab a 1"))).toBe(true);

    await step(() => scoped.activateTab("p1", 2));
    expect(mounted()).toBe("c,b");
    expect(screen.queryByText(/^tab a/u)).toBeNull();

    await step(() => scoped.activateTab("p1", 0));
    expect(mounted()).toBe("a,c");
    expect(screen.getByText("tab a 0")).toBeTruthy();

    await step(() => clock.advance(999));
    expect(mounted()).toBe("a,c");
    await step(() => clock.advance(1));
    expect(mounted()).toBe("a");
    expect(screen.queryByText(/^tab c/u)).toBeNull();
  });

  test("24. a leave guard in a hidden tile is not asked: closing that tab goes ahead", async () => {
    guards.asked.length = 0;
    const { scoped, tabIds } = await keptTiles(["a", "g"], 1);
    guards.allow = false;
    await step(() => scoped.activateTab("p1", 0));
    expect(guards.asked).toEqual(["g"]);
    expect(mounted()).toBe("g");

    guards.allow = true;
    await step(() => scoped.activateTab("p1", 0));
    expect(mounted()).toBe("a,g");
    expect(isHidden(screen.getByText("tab g 0"))).toBe(true);

    guards.allow = false;
    guards.asked.length = 0;
    await step(() => scoped.closeTab("p1", 1));
    expect(guards.asked).toEqual([]);
    expect(tabIds()).toEqual(["a"]);
  });
});

const VersionView = ({
  params,
  preloaded,
}: ViewProps<{ readonly id: string }, number>) => (
  <p>
    {params.id}:{preloaded}
  </p>
);

test("opening a kept tab again shows the new loader result", async () => {
  let version = 0;
  const page = defineEntrypoint<{ readonly id: string }, number>({
    loader: () => ++version,
    params: paramsSchema(type({ id: "string" })),
    tileset: true,
  });
  const { actions } = await keptTiles(
    ["b"],
    0,
    entrypointModules("/features/page/workspace", page as never, {
      view: VersionView as never,
    })
  );
  const first = page.link({ id: "a" });
  await actOn(async () => {
    await actions.open(first);
  });
  expect(screen.getByText("a:1")).toBeTruthy();
  actions.invalidate(first);
  await actOn(async () => {
    await actions.open(first);
  });
  expect(screen.getByText("a:2")).toBeTruthy();
  await actOn(async () => {
    await actions.open(tab("b"));
  });
  const leave = actions.prepare(first);
  await actOn(async () => {
    await actions.open(first);
  });
  leave();
  expect(screen.getByText("a:3")).toBeTruthy();
});

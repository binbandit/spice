// Tilesets: pane operations, tab closing policies, previews, minimum panes and reopening closed tabs
// (spec 4.7.3 tests 25-27, 29, 30; research/01b-dune-navigation.md 2.9).

import { describe, expect, test } from "bun:test";

import { type } from "arktype";

import type {
  Link,
  Panes,
  TileRow,
  TilesetRouteConfig,
} from "@/impl/navigation-types";
import { flushMicrotasks } from "@/support/async";
import { catalogOf, entrypoint, paramsSchema } from "@/support/catalog";
import { navigation } from "@/support/navigation";
import { runtimeOf } from "@/support/runtime";

const { listTilePanes, locationText } = navigation;

const doc = entrypoint<{ readonly id: string }>("/features/doc/workspace", {
  params: paramsSchema(type({ id: "string" })),
  tileset: true,
});
const routeOf = (config: TilesetRouteConfig = {}) =>
  entrypoint<{ readonly tilesetId: string }>("/features/grid/workspace", {
    params: paramsSchema(type({ tilesetId: "string" })),
    tileset: { role: "route", ...config },
  });
// Discovery binds `doc` to its id, so its links can be made before each test builds its own runtime.
catalogOf([doc]);
const tab = (id: string) => doc.declaration.link({ id });
const pane = (id: string, tabs: readonly Link[], active = 0): Panes => ({
  active,
  id,
  kind: "pane",
  tabs,
  window: "main",
});

/** A runtime showing one tileset created with `panes`, plus readers for its row. */
const tilesetOf = async (panes: Panes, config?: TilesetRouteConfig) => {
  const harness = runtimeOf([doc, routeOf(config)]);
  const [first] = listTilePanes(panes);
  const tilesetId =
    harness.actions.createTileset(first?.tabs[0] ?? tab("a"), panes) ?? "";
  await flushMicrotasks();
  const row = (): TileRow | null =>
    harness.runtime.tilesets.row(tilesetId).get();
  const tabs = (paneId: string) => {
    const found = listTilePanes(row()?.layout.panes ?? pane("none", [])).find(
      (node) => node.id === paneId
    );
    return {
      active: found?.active ?? -1,
      tabs: (found?.tabs ?? []).map((link) => locationText(link)),
    };
  };
  return {
    ...harness,
    row,
    scoped: harness.actions.tileset(tilesetId),
    tabs,
    tilesetId,
  };
};
const docText = (id: string) => `workspace:view:doc?{"id":"${id}"}`;

/** The outer split ratio after closing p2 out of [p1 | [p2 | p3]] split at `outer` and `inner`. */
const ratioWithout = async (outer: number, inner: number) => {
  const { row, scoped } = await tilesetOf({
    children: [
      pane("p1", [tab("a")]),
      {
        children: [pane("p2", [tab("b")]), pane("p3", [tab("c")])],
        direction: "row",
        kind: "split",
        ratio: inner,
      },
    ],
    direction: "row",
    kind: "split",
    ratio: outer,
  });
  scoped.closePane("p2");
  await flushMicrotasks();
  const panes = row()?.layout.panes;
  return panes?.kind === "split" ? panes.ratio : "not a split";
};

describe("tilesets", () => {
  test("createTileset opens the route naming the new tileset", async () => {
    const { row, state, tilesetId } = await tilesetOf(pane("p1", [tab("a")]));
    expect(tilesetId).toMatch(/^t-[0-9a-f]{8}$/u);
    expect(locationText(state().surfaces.workspace?.committed as Link)).toBe(
      `workspace:view:grid?{"tilesetId":"${tilesetId}"}`
    );
    expect(row()?.focus).toBe("p1");
  });

  test("25. split adds a pane on the side and focuses it; closing a pane gives its area back", async () => {
    const { row, scoped } = await tilesetOf(pane("p1", [tab("a")]));
    scoped.split("row");
    await flushMicrotasks();
    expect(row()?.layout.panes).toMatchObject({
      direction: "row",
      kind: "split",
    });
    expect(
      listTilePanes(row()?.layout.panes as Panes).map((node) => node.id)
    ).toEqual(["p1", "p2"]);
    expect(row()?.focus).toBe("p2");
    scoped.closePane("p1");
    await flushMicrotasks();
    expect(row()?.layout.panes).toMatchObject({ id: "p2", kind: "pane" });
  });

  test("25. resizeSplit stores a ratio inside (0, 1) as given, ignores 0 and 1, and drops an even 0.5", async () => {
    const { row, scoped } = await tilesetOf({
      children: [pane("p1", [tab("a")]), pane("p2", [tab("b")])],
      direction: "row",
      kind: "split",
    });
    const ratioAfter = async (ratio: number) => {
      scoped.resizeSplit([], ratio);
      await flushMicrotasks();
      const panes = row()?.layout.panes;
      return panes?.kind === "split" ? panes.ratio : "not a split";
    };
    expect(await ratioAfter(0.3)).toBe(0.3);
    expect(await ratioAfter(0.999)).toBe(0.999);
    expect(await ratioAfter(0)).toBe(0.999);
    expect(await ratioAfter(1)).toBe(0.999);
    expect(await ratioAfter(0.5)).toBeUndefined();
  });

  test("25. removing a pane gives its area to the rest by proportion, clamped to [0.02, 0.98]", async () => {
    expect(await ratioWithout(0.5, 0.5)).toBeCloseTo(2 / 3);
    expect(await ratioWithout(0.6, 0.3)).toBeCloseTo(0.6 / 0.88);
    expect(await ratioWithout(0.99, 0.99)).toBe(0.98);
  });
});

describe("tabs", () => {
  const threeTabs = pane("p1", [tab("a"), tab("b"), tab("c")]);

  test("26. closing the active tab activates its neighbour by default", async () => {
    const { scoped, tabs } = await tilesetOf(threeTabs);
    scoped.activateTab("p1", 2);
    scoped.activateTab("p1", 0);
    scoped.activateTab("p1", 1);
    await flushMicrotasks();
    scoped.closeTab("p1", 1);
    await flushMicrotasks();
    expect(tabs("p1")).toEqual({
      active: 1,
      tabs: [docText("a"), docText("c")],
    });
  });

  test("26. with close: recent, closing the active tab activates the most recently active remaining tab", async () => {
    const { scoped, tabs } = await tilesetOf(threeTabs, { close: "recent" });
    scoped.activateTab("p1", 2);
    scoped.activateTab("p1", 0);
    scoped.activateTab("p1", 1);
    await flushMicrotasks();
    scoped.closeTab("p1", 1);
    await flushMicrotasks();
    expect(tabs("p1")).toEqual({
      active: 0,
      tabs: [docText("a"), docText("c")],
    });
  });

  test("openInPane adds a tab and activates it unless asked not to", async () => {
    const { scoped, tabs } = await tilesetOf(pane("p1", [tab("a")]));
    scoped.openInPane(tab("b"), "p1");
    scoped.openInPane(tab("c"), "p1", { activate: false });
    await flushMicrotasks();
    expect(tabs("p1")).toEqual({
      active: 1,
      tabs: [docText("a"), docText("b"), docText("c")],
    });
  });

  test("27. opening with a preview class replaces that preview tab in place; pinTab keeps it", async () => {
    const { actions, tabs } = await tilesetOf(pane("p1", [tab("a")]));
    await actions.open(tab("b"), { preview: "peek" });
    await actions.open(tab("c"), { preview: "peek" });
    await flushMicrotasks();
    expect(tabs("p1").tabs).toEqual([docText("a"), docText("c")]);
    actions.pinTab("p1", 1);
    await actions.open(tab("d"), { preview: "peek" });
    await flushMicrotasks();
    expect(tabs("p1").tabs).toEqual([docText("a"), docText("c"), docText("d")]);
  });
});

describe("route rules", () => {
  test("29. a route with minPanes: 2 closes when its row drops to one pane: the remaining tab takes the slot", async () => {
    const { scoped, state } = await tilesetOf(
      {
        children: [pane("p1", [tab("a")]), pane("p2", [tab("b")])],
        direction: "row",
        kind: "split",
      },
      { minPanes: 2 }
    );
    scoped.closePane("p2");
    await flushMicrotasks();
    expect(locationText(state().surfaces.workspace?.committed as Link)).toBe(
      docText("a")
    );
  });

  test("without minPanes, a row keeps its route down to one pane", async () => {
    const { scoped, state, tilesetId } = await tilesetOf({
      children: [pane("p1", [tab("a")]), pane("p2", [tab("b")])],
      direction: "row",
      kind: "split",
    });
    scoped.closePane("p2");
    await flushMicrotasks();
    expect(locationText(state().surfaces.workspace?.committed as Link)).toBe(
      `workspace:view:grid?{"tilesetId":"${tilesetId}"}`
    );
  });

  test("30. reopenClosedTab puts a closed tab back at its pane and index", async () => {
    const { actions, scoped, tabs } = await tilesetOf(
      pane("p1", [tab("a"), tab("b"), tab("c")]),
      {
        reopen: { max: 5 },
      }
    );
    scoped.closeTab("p1", 1);
    await flushMicrotasks();
    expect(tabs("p1").tabs).toEqual([docText("a"), docText("c")]);
    expect(actions.reopenClosedTab()).toBe(true);
    await flushMicrotasks();
    expect(tabs("p1")).toEqual({
      active: 1,
      tabs: [docText("a"), docText("b"), docText("c")],
    });
  });

  test("30. reopen.max bounds the memory, and existing: activate focuses a tab that is open again", async () => {
    const { actions, scoped, tabs } = await tilesetOf(
      pane("p1", [tab("a"), tab("b"), tab("c")]),
      {
        reopen: { existing: "activate", max: 1 },
      }
    );
    scoped.closeTab("p1", 2);
    scoped.closeTab("p1", 1);
    await flushMicrotasks();
    scoped.openInPane(tab("b"), "p1", { activate: false });
    await flushMicrotasks();
    expect(actions.reopenClosedTab()).toBe(true);
    await flushMicrotasks();
    expect(tabs("p1")).toEqual({
      active: 1,
      tabs: [docText("a"), docText("b")],
    });
    expect(actions.reopenClosedTab()).toBe(false);
  });
});

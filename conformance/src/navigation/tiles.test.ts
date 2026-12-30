// Tilesets: pane operations, tab closing policies, previews, minimum panes, reopening closed tabs, and tabs that
// facts make unavailable.

import { describe, expect, test } from "bun:test";

import { type } from "arktype";

import type {
  Link,
  Panes,
  TileActions,
  TileLayout,
  TileRow,
  TilesetRouteConfig,
} from "@/impl/navigation-types";
import { flushMicrotasks } from "@/support/async";
import { catalogOf, entrypoint, paramsSchema } from "@/support/catalog";
import { navigation } from "@/support/navigation";
import { runtimeOf } from "@/support/runtime";

const { available, listTilePanes, locationText, retained, unavailable } =
  navigation;

/** Facts name the ids whose docs are not plainly available. */
interface DocFacts {
  readonly retained?: string;
  readonly unavailable?: string;
}
const doc = entrypoint<{ readonly id: string }, undefined, DocFacts>(
  "/features/doc/workspace",
  {
    availability: (facts, link) => {
      const { id } = link.params as { readonly id: string };
      if (facts.unavailable?.includes(id) === true) {
        return unavailable("off");
      }
      return facts.retained?.includes(id) === true
        ? retained("sunset")
        : available();
    },
    params: paramsSchema(type({ id: "string" })),
    tileset: true,
  }
);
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

const closePane = (scoped: TileActions) => scoped.closePane("p2");
const closeItsLastTab = (scoped: TileActions) => scoped.closeTab("p2", 0);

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

  test("26. with close: row-recent, closing the focused pane focuses the pane visited most recently, not its sibling", async () => {
    const threePanes: Panes = {
      children: [
        pane("p1", [tab("a")]),
        {
          children: [pane("p2", [tab("b")]), pane("p3", [tab("c")])],
          direction: "row",
          kind: "split",
          ratio: 0.5,
        },
      ],
      direction: "row",
      kind: "split",
      ratio: 0.5,
    };
    const focusAfterClosingP2 = async (
      close: NonNullable<TilesetRouteConfig["close"]>,
      closeP2: (scoped: TileActions) => void
    ) => {
      const { row, scoped } = await tilesetOf(threePanes, { close });
      scoped.focusPane("p3");
      scoped.focusPane("p1");
      scoped.focusPane("p2");
      await flushMicrotasks();
      closeP2(scoped);
      await flushMicrotasks();
      return row()?.focus;
    };
    expect(await focusAfterClosingP2("row-recent", closePane)).toBe("p1");
    expect(await focusAfterClosingP2("row-recent", closeItsLastTab)).toBe("p1");
    expect(await focusAfterClosingP2("neighbour", closePane)).toBe("p3");
    expect(await focusAfterClosingP2("recent", closePane)).toBe("p3");
  });

  test("back-to-back tab opens without resolvers both join the shown row", async () => {
    const { actions, tabs } = await tilesetOf(pane("p1", [tab("a")]));
    const results = await Promise.all([
      actions.open(tab("b")),
      actions.open(tab("c")),
    ]);
    expect(results).toEqual(["presented", "presented"]);
    expect(tabs("p1").tabs).toEqual([docText("a"), docText("b"), docText("c")]);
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

const route = routeOf();
const plain = entrypoint("/features/plain/workspace");
const gridText = (tilesetId: string) =>
  `workspace:view:grid?{"tilesetId":"${tilesetId}"}`;
/** Each tileset as its id, name, focus and panes (`<pane>:<active>:<tab ids>`). */
const summary = (harness: ReturnType<typeof runtimeOf>) =>
  harness.runtime.tilesets.index.get().map((tilesetId) => {
    const row = harness.runtime.tilesets.row(tilesetId).get();
    const panes = listTilePanes(row?.layout.panes ?? pane("none", [])).map(
      (node) =>
        `${node.id}:${String(node.active)}:${node.tabs
          .map((link) => (link.params as { readonly id: string }).id)
          .join("")}`
    );
    return { focus: row?.focus, name: row?.layout.name, panes, tilesetId };
  });
const committed = (harness: ReturnType<typeof runtimeOf>) =>
  locationText(harness.state().surfaces.workspace?.committed as Link);

/** Two tilesets: the shown one split [a b | a c], the other [c a]. */
const twoTilesets = async () => {
  const harness = runtimeOf([doc, route]);
  const first =
    harness.actions.createTileset(tab("a"), {
      children: [
        pane("p1", [tab("a"), tab("b")], 1),
        pane("p2", [tab("a"), tab("c")]),
      ],
      direction: "row",
      kind: "split",
      ratio: 0.5,
    }) ?? "";
  await flushMicrotasks();
  const second =
    harness.actions.createTileset(tab("a"), pane("p1", [tab("c"), tab("a")]), {
      open: false,
    }) ?? "";
  await flushMicrotasks();
  const panesOf = (tilesetId: string) =>
    summary(harness).find((row) => row.tilesetId === tilesetId)?.panes;
  return { first, harness, panesOf, second };
};

describe("tileset actions", () => {
  test("createTilesetAt creates a tileset under the route link's id with the tab in one pane, and opens the route", async () => {
    const harness = runtimeOf([doc, plain, route]);
    expect(
      harness.actions.createTilesetAt(
        route.declaration.link({ tilesetId: "t-fixed" }),
        tab("a"),
        { paneId: "px" }
      )
    ).toBe(true);
    expect(
      harness.actions.createTilesetAt(
        route.declaration.link({ tilesetId: "t-quiet" }),
        tab("b"),
        { name: "Quiet", open: false }
      )
    ).toBe(true);
    await flushMicrotasks();
    expect(summary(harness)).toEqual([
      {
        focus: "px",
        name: "Tileset 1",
        panes: ["px:0:a"],
        tilesetId: "t-fixed",
      },
      { focus: "p1", name: "Quiet", panes: ["p1:0:b"], tilesetId: "t-quiet" },
    ]);
    expect(harness.runtime.tilesets.row("t-fixed").get()?.layout.route).toEqual(
      route.declaration.link({ tilesetId: "t-fixed" })
    );
    expect(committed(harness)).toBe(gridText("t-fixed"));
  });

  test("createTilesetAt refuses a taken id, a tab that cannot be a tab, a link that is no route, and a route needing two panes", () => {
    const harness = runtimeOf([doc, plain, route]);
    const at = (tilesetId: string) => route.declaration.link({ tilesetId });
    expect(harness.actions.createTilesetAt(at("t-one"), tab("a"))).toBe(true);
    expect(harness.actions.createTilesetAt(at("t-one"), tab("b"))).toBe(false);
    expect(
      harness.actions.createTilesetAt(at("t-two"), plain.declaration.link())
    ).toBe(false);
    expect(harness.actions.createTilesetAt(tab("z"), tab("b"))).toBe(false);
    const pairs = routeOf({ minPanes: 2 });
    expect(
      runtimeOf([doc, pairs]).actions.createTilesetAt(
        pairs.declaration.link({ tilesetId: "t-pair" }),
        tab("a")
      )
    ).toBe(false);
  });

  test("retargeting a preview preserves the preview class and rewrites previous focus", async () => {
    const { actions, state, tabs, tilesetId } = await tilesetOf(
      pane("p1", [tab("a")]),
      { history: "tab" }
    );
    await actions.open(tab("draft"), { preview: "peek" });
    await actions.open(tab("other"), { history: "push" });
    actions.retargetTabs(tab("draft"), tab("saved"));
    expect(state().history.entries.at(-2)?.tiles).toMatchObject({
      [tilesetId]: { tab: docText("saved"), preview: "peek" },
    });
    await actions.open(tab("next"), { preview: "peek" });
    expect(tabs("p1").tabs).toEqual([
      docText("a"),
      docText("next"),
      docText("other"),
    ]);
  });

  test("retargetTabs replaces every tab equal to one link with another, in the tilesets named or all of them", async () => {
    const { first, harness, panesOf, second } = await twoTilesets();
    harness.actions.retargetTabs(tab("a"), tab("x"), { tilesets: [first] });
    await flushMicrotasks();
    expect(panesOf(first)).toEqual(["p1:1:xb", "p2:0:xc"]);
    expect(panesOf(second)).toEqual(["p1:0:ca"]);
    harness.actions.retargetTabs(tab("a"), tab("y"));
    harness.actions.retargetTabs(tab("c"), tab("b"));
    await flushMicrotasks();
    expect(panesOf(first)).toEqual(["p1:1:xb", "p2:0:xb"]);
    expect(panesOf(second)).toEqual(["p1:0:by"]);
  });

  test("closeTabs closes every tab equal to a link; a tileset left without tabs closes, and its route with it", async () => {
    const { first, harness, panesOf, second } = await twoTilesets();
    harness.actions.closeTabs(tab("a"));
    await flushMicrotasks();
    expect(panesOf(first)).toEqual(["p1:0:b", "p2:0:c"]);
    expect(panesOf(second)).toEqual(["p1:0:c"]);
    expect(committed(harness)).toBe(gridText(first));
    harness.actions.closeTabs(tab("b"));
    harness.actions.closeTabs(tab("c"));
    await flushMicrotasks();
    expect(summary(harness)).toEqual([]);
    expect(harness.state().surfaces.workspace?.committed).toBeNull();
  });
});

describe("close history", () => {
  test("a background close keeps focus, replace rewrites it and push records a new active tab", async () => {
    const { scoped, state, tabs } = await tilesetOf(
      pane("p1", [tab("a"), tab("b"), tab("c"), tab("d")]),
      { history: "tab" }
    );
    scoped.activateTab("p1", 1);
    const count = state().history.entries.length;
    scoped.closeTab("p1", 3, { history: "push" });
    expect(tabs("p1").active).toBe(1);
    expect(state().history.entries).toHaveLength(count);
    scoped.closeTab("p1", 1, { history: "replace" });
    expect(state().history.entries).toHaveLength(count);
    scoped.closeTab("p1", 1, { history: "push" });
    expect(state().history.entries).toHaveLength(count + 1);
    expect(tabs("p1")).toEqual({ active: 0, tabs: [docText("a")] });
  });

  test("a row-recent close records the selected pane even across a split", async () => {
    const { scoped, state, row, tilesetId } = await tilesetOf(
      {
        children: [
          pane("left", [tab("a")]),
          pane("right", [tab("b"), tab("c")]),
        ],
        direction: "row",
        kind: "split",
      },
      { close: "row-recent", history: "tab" }
    );
    scoped.focusPane("right");
    const count = state().history.entries.length;
    scoped.closeTab("right", 0, { history: "push" });
    expect(row()?.focus).toBe("left");
    expect(state().history.entries.at(-1)?.tiles).toMatchObject({
      [tilesetId]: { pane: "left", tab: docText("a") },
    });
    scoped.closePane("left", { history: "push" });
    expect(row()?.focus).toBe("right");
    expect(state().history.entries).toHaveLength(count + 2);
    scoped.closePane("right", { history: "push" });
    expect(row()).toBeNull();
    expect(state().surfaces.workspace?.committed).toBeNull();
    expect(state().history.entries.length).toBeLessThanOrEqual(count + 2);
  });

  test("closing the final tab can record the surviving empty pane", async () => {
    const { scoped, state, tabs, tilesetId } = await tilesetOf(
      pane("p1", [tab("a")]),
      { history: "tab" }
    );
    const count = state().history.entries.length;
    scoped.closeTab("p1", 0, { history: "push" });
    expect(tabs("p1").tabs).toEqual([]);
    expect(state().history.entries).toHaveLength(count + 1);
    expect(state().history.entries.at(-1)?.tiles).toMatchObject({
      [tilesetId]: { pane: "p1", tab: null },
    });
  });

  test("closing the last pane on a keyed route retains an empty row and honors replace", async () => {
    const panel = entrypoint<{ readonly tilesetId: string }>(
      "/features/panel/rhs",
      {
        params: paramsSchema(type({ tilesetId: "string" })),
        tileset: { history: "tab", role: "route", rows: "per-key" },
      }
    );
    const page = entrypoint("/features/page/rhs", { tileset: true });
    const { actions, runtime, state } = runtimeOf([plain, page, panel], {
      runtime: { follow: { rhs: locationText } },
      surfaces: navigation.declareSurfaces(
        { rhs: "single" },
        { follow: { rhs: "workspace" } }
      ),
    });
    await actions.open(plain.declaration.link());
    await actions.open(page.declaration.link());
    const id = runtime.tilesets.focused.get() ?? "";
    const count = state().history.entries.length;
    actions.tileset(id).closePane("p1", { history: "replace" });
    expect(state().history.entries).toHaveLength(count);
    expect(runtime.tilesets.row(id).get()?.layout.panes).toMatchObject({
      tabs: [],
    });
    expect(state().history.entries.at(-1)?.tiles).toMatchObject({
      [id]: { tab: null },
    });
  });
});

describe("unavailable tabs", () => {
  test("facts close the unavailable tabs of every tileset, shown or not, each row in one change", async () => {
    const { first, harness, panesOf, second } = await twoTilesets();
    const changes: string[] = [];
    for (const tilesetId of [first, second]) {
      harness.runtime.tilesets
        .row(tilesetId)
        .subscribe(() => changes.push(tilesetId));
    }
    const { length } = harness.state().history.entries;
    harness.facts.set({ retained: "c", unavailable: "a" });
    expect(panesOf(first)).toEqual(["p1:0:b", "p2:0:c"]);
    expect(panesOf(second)).toEqual(["p1:0:c"]);
    expect(changes).toEqual([first, second]);
    expect(harness.state().history.entries).toHaveLength(length);
    expect(committed(harness)).toBe(gridText(first));
  });

  test("a tileset left without tabs closes in place, and reopenClosedTab skips blocked tabs", async () => {
    const { actions, facts, row, scoped, state, tabs } = await tilesetOf(
      pane("p1", [tab("a"), tab("b"), tab("c")]),
      { reopen: { max: 5 } }
    );
    scoped.closeTab("p1", 0);
    scoped.closeTab("p1", 0);
    facts.set({ unavailable: "b" });
    expect(actions.reopenClosedTab()).toBe(true);
    expect(tabs("p1").tabs).toEqual([docText("a"), docText("c")]);
    const { length } = state().history.entries;
    facts.set({ unavailable: "abc" });
    expect(row()).toBeNull();
    expect(state().surfaces.workspace?.committed).toBeNull();
    expect(state().history.entries).toHaveLength(length);
  });

  test("tile actions cannot add a tab that cannot be opened", async () => {
    const { harness, panesOf, second } = await twoTilesets();
    const scoped = harness.actions.tileset(second);
    const at = route.declaration.link({ tilesetId: "t-off" });
    harness.facts.set({ retained: "y", unavailable: "x" });
    for (const id of ["x", "y"]) {
      const mixed = pane("p1", [tab("a"), tab(id)]);
      scoped.openInPane(tab(id), "p1");
      scoped.split("row", { tab: tab(id) });
      scoped.setPanes(mixed);
      harness.actions.retargetTabs(tab("a"), tab(id));
      expect(harness.actions.createTileset(tab("a"), mixed)).toBeNull();
      expect(harness.actions.createTilesetAt(at, tab(id))).toBe(false);
    }
    await flushMicrotasks();
    expect(panesOf(second)).toEqual(["p1:0:ca"]);
    expect(harness.runtime.tilesets.index.get()).toHaveLength(2);
  });

  test("saved tilesets and history load without what is unavailable", async () => {
    const layoutOf = (id: string, ids: readonly string[]): TileLayout => ({
      id,
      name: id,
      panes: pane("p1", ids.map(tab)),
      route: route.declaration.link({ tilesetId: id }),
    });
    const entries = [
      { key: "1", workspace: tab("a") },
      { key: "2", workspace: tab("b") },
      { key: "3", workspace: route.declaration.link({ tilesetId: "t-2" }) },
    ];
    const { runtime, state } = runtimeOf([doc, route], {
      facts: { retained: "c", unavailable: "b" },
      runtime: {
        history: {
          load: () => Promise.resolve({ entries, index: 2 }),
          save: () => null,
        },
        tilesets: {
          load: () =>
            Promise.resolve([
              layoutOf("t-1", ["a", "b", "c"]),
              layoutOf("t-2", ["b"]),
            ]),
          save: () => null,
        },
      },
    });
    await flushMicrotasks();
    expect(runtime.tilesets.index.get()).toEqual(["t-1"]);
    expect(runtime.tilesets.row("t-1").get()?.layout.panes).toEqual(
      pane("p1", [tab("a"), tab("c")])
    );
    expect(state().surfaces.workspace?.committed).toEqual(tab("a"));
  });

  test("tabs that are unavailable at boot stay saved until facts bring them back or close them", async () => {
    const pairs = routeOf({ history: "tab", minPanes: 2 });
    const history = Promise.withResolvers<null>();
    let saves = 0;
    catalogOf([doc, pairs]);
    const splitOf = (left: Panes, right: string): Panes => ({
      children: [left, pane("p2", [tab(right)])],
      direction: "row",
      kind: "split",
    });
    const layoutOf = (id: string, panes: Panes): TileLayout => ({
      id,
      name: id,
      panes,
      route: pairs.declaration.link({ tilesetId: id }),
    });
    const untouched = splitOf(pane("p1", [tab("a")]), "b");
    const hidden = splitOf(pane("p1", [tab("b")]), "b");
    const closing = splitOf(pane("p1", [tab("c")]), "c");
    let saved: readonly TileLayout[] = [
      layoutOf("t-1", untouched),
      layoutOf("t-2", splitOf(pane("p1", [tab("a"), tab("b")]), "b")),
      layoutOf("t-3", hidden),
      layoutOf("t-4", closing),
    ];
    const savedPanes = () => saved.map(({ id, panes }) => [id, panes]);
    const { actions, facts, runtime } = runtimeOf([doc, pairs], {
      facts: { unavailable: "bc" },
      runtime: {
        history: {
          load: () => history.promise,
          save: () => {
            saves += 1;
          },
        },
        tilesets: {
          load: () => Promise.resolve(saved),
          save: (layouts) => {
            saved = layouts;
          },
        },
      },
    });
    const { index, row } = runtime.tilesets;
    const shownPanes = () =>
      index.get().map((id) => [id, row(id).get()?.layout.panes]);
    await flushMicrotasks();
    void actions.tileset("t-2").openInPane(tab("d"), "p1");
    await flushMicrotasks();
    expect(shownPanes()).toEqual([
      ["t-1", pane("p1", [tab("a")])],
      ["t-2", pane("p1", [tab("a"), tab("d")], 1)],
    ]);
    const edited = splitOf(pane("p1", [tab("a"), tab("b"), tab("d")], 2), "b");
    const kept = [
      ["t-1", untouched],
      ["t-2", edited],
      ["t-3", hidden],
    ];
    expect(savedPanes()).toEqual([...kept, ["t-4", closing]]);
    facts.set({ unavailable: "c" });
    await flushMicrotasks();
    expect(shownPanes()).toEqual(kept);
    expect(savedPanes()).toEqual(kept);
    expect(saves).toBe(0);
    history.resolve(null);
  });
});

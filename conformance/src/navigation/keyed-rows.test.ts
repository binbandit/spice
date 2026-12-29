// Per-key tile rows: a `rows: "per-key"` tileset route on a following slot keeps one row per key of the followed
// slot.

import { describe, expect, test } from "bun:test";

import { type } from "arktype";

import type { Link, Surfaces } from "@/impl/navigation-types";
import { flushMicrotasks } from "@/support/async";
import { catalogOf, entrypoint, paramsSchema } from "@/support/catalog";
import { navigation } from "@/support/navigation";
import { runtimeOf } from "@/support/runtime";

const { available, declareSurfaces, listTilePanes, locationText, retained } =
  navigation;

const perKeyRoute = (folder: string) =>
  entrypoint<{ readonly tilesetId?: string }>(folder, {
    params: paramsSchema(type({ "tilesetId?": "string" })),
    tileset: { role: "route", rows: "per-key" },
  });
const chat = entrypoint<{ readonly id: string }>("/features/chat/workspace", {
  params: paramsSchema(type({ id: "string" })),
});
const panel = perKeyRoute("/features/panel/rhs");
const page = entrypoint<
  { readonly url: string },
  undefined,
  { readonly sunset?: boolean }
>("/features/page/rhs", {
  availability: ({ sunset }) =>
    sunset === true ? retained("sunset") : available(),
  params: paramsSchema(type({ url: "string" })),
  tileset: true,
});
// Discovery binds the declarations, so their links can be made before each test builds its runtime.
catalogOf(
  [chat, panel, page],
  declareSurfaces({ rhs: "single" }, { follow: { rhs: "workspace" } })
);

const following: Surfaces = declareSurfaces(
  { rhs: "single" },
  { follow: { rhs: "workspace" } }
);
const keyOf = (id: string) => locationText(chat.declaration.link({ id })) ?? "";

/** A runtime whose rhs follows the workspace, keyed by the workspace's location text. */
const keyedRuntime = () => {
  const harness = runtimeOf([chat, panel, page], {
    runtime: { follow: { rhs: (link) => locationText(link) } },
    surfaces: following,
  });
  const { runtime, state } = harness;
  /** Runs one navigation and lets the tileset stores settle. */
  const step = async (run: () => unknown) => {
    await run();
    await flushMicrotasks();
    await runtime.tilesets.settled();
  };
  const rows = () =>
    runtime.tilesets.index.get().flatMap((tilesetId) => {
      const row = runtime.tilesets.row(tilesetId).get();
      if (row === null) {
        return [];
      }
      const tabs = listTilePanes(row.layout.panes).flatMap((pane) =>
        pane.tabs.map((tab) => (tab.params as { readonly url: string }).url)
      );
      return [
        {
          key: row.layout.key,
          name: row.layout.name,
          route: row.layout.route,
          tabs,
          tilesetId,
        },
      ];
    });
  /** The tileset id the rhs route currently names, or null. */
  const shownRow = () => {
    const committed = state().surfaces.rhs?.committed as Link<{
      readonly tilesetId?: string;
    }> | null;
    return committed?.params.tilesetId ?? null;
  };
  const rowFor = (id: string) => rows().find((row) => row.key === keyOf(id));
  return { ...harness, rowFor, rows, shownRow, step };
};
const openChat = (harness: ReturnType<typeof keyedRuntime>, id: string) =>
  harness.step(() => harness.actions.open(chat.declaration.link({ id })));
const openPage = (harness: ReturnType<typeof keyedRuntime>, url: string) =>
  harness.step(() => harness.actions.open(page.declaration.link({ url })));

describe("declaration", () => {
  test("a per-key route on a slot that follows nothing fails runtime creation", () => {
    expect(() =>
      runtimeOf([perKeyRoute("/features/panel/rhs")], {
        surfaces: declareSurfaces({ rhs: "single" }),
      })
    ).toThrow(
      'Tileset route "rhs:panel" declares rows: "per-key" on slot "rhs", which follows no slot; declare the slot with declareSurfaces({ … }, { follow })'
    );
  });

  test("a followed slot holds at most one per-key route", () => {
    const host = entrypoint("/features/host/rhs");
    expect(() =>
      runtimeOf(
        [
          host,
          perKeyRoute("/features/panel/rhs"),
          perKeyRoute("/features/host/rhs/inner"),
        ],
        {
          runtime: { follow: { rhs: (link) => locationText(link) } },
          surfaces: following,
        }
      )
    ).toThrow(
      'Slot "rhs" holds two per-key tileset routes, "rhs:host/inner" and "rhs:panel"; a followed slot holds at most one'
    );
  });
});

describe("rows per key", () => {
  test("a tab opened under a key creates that key's row, named after it, and the slot shows its route", async () => {
    const harness = keyedRuntime();
    await openChat(harness, "A");
    await openPage(harness, "1");
    const row = harness.rowFor("A");
    expect(row).toMatchObject({
      key: keyOf("A"),
      name: keyOf("A"),
      tabs: ["1"],
    });
    expect(harness.shownRow()).toBe(row?.tilesetId ?? "missing");
    expect(locationText(row?.route as Link)).toBe(
      `rhs:rhs:panel?{"tilesetId":"${row?.tilesetId ?? ""}"}`
    );
    await openPage(harness, "2");
    expect(harness.rows()).toHaveLength(1);
    expect(harness.rowFor("A")?.tabs).toEqual(["1", "2"]);
  });

  test("another key gets its own row, and returning to a key shows its row again", async () => {
    const harness = keyedRuntime();
    await openChat(harness, "A");
    await openPage(harness, "1");
    await openChat(harness, "B");
    expect(harness.shownRow()).toBeNull();
    await openPage(harness, "3");
    expect(harness.rowFor("B")?.tabs).toEqual(["3"]);
    expect(harness.shownRow()).toBe(
      harness.rowFor("B")?.tilesetId ?? "missing"
    );
    await openChat(harness, "A");
    expect(harness.shownRow()).toBe(
      harness.rowFor("A")?.tilesetId ?? "missing"
    );
  });

  test("opening the route without a tileset id shows the current key's row, creating an empty one", async () => {
    const harness = keyedRuntime();
    await openChat(harness, "C");
    await harness.step(() => harness.actions.open(panel.declaration.link({})));
    const row = harness.rowFor("C");
    expect(row?.tabs).toEqual([]);
    expect(harness.shownRow()).toBe(row?.tilesetId ?? "missing");
  });

  test("closing the row the slot shows closes the slot", async () => {
    const harness = keyedRuntime();
    await openChat(harness, "A");
    await openPage(harness, "1");
    await harness.step(() =>
      harness.actions.closeTileset(harness.shownRow() ?? "")
    );
    expect(harness.state().surfaces.rhs?.committed).toBeNull();
    expect(harness.rows()).toEqual([]);
  });
});

test("saved history that shows a key's row that is gone comes back without it", async () => {
  const link = chat.declaration.link({ id: "A" });
  const rhs = panel.declaration.link({ tilesetId: "t-1" });
  const { state } = runtimeOf([chat, panel, page], {
    runtime: {
      follow: { rhs: (key) => locationText(key) },
      history: {
        load: () =>
          Promise.resolve({
            entries: [{ key: "1", rhs, workspace: link }],
            index: 0,
          }),
        save: () => null,
      },
    },
    surfaces: following,
  });
  await flushMicrotasks();
  expect(state().surfaces.workspace?.committed).toEqual(link);
  expect(state().surfaces.rhs?.committed).toBeNull();
});

describe("rekey", () => {
  test("rekey merges tabs that cannot be opened anew: they were open already", async () => {
    const harness = keyedRuntime();
    await openChat(harness, "A");
    await openPage(harness, "1");
    await openChat(harness, "B");
    await openPage(harness, "2");
    harness.facts.set({ sunset: true });
    await harness.step(() =>
      harness.actions.rekey("rhs", { from: keyOf("A"), to: keyOf("B") })
    );
    expect(harness.rowFor("B")?.tabs).toEqual(["2", "1"]);
  });

  test("rekey moves a key's row to a key without one; the row keeps its name", async () => {
    const harness = keyedRuntime();
    await openChat(harness, "A");
    await openPage(harness, "1");
    await openChat(harness, "B");
    await harness.step(() =>
      harness.actions.rekey("rhs", { from: keyOf("A"), to: keyOf("D") })
    );
    expect(harness.rowFor("A")).toBeUndefined();
    expect(harness.rowFor("D")).toMatchObject({
      name: keyOf("A"),
      tabs: ["1"],
    });
    await openChat(harness, "D");
    expect(harness.shownRow()).toBe(
      harness.rowFor("D")?.tilesetId ?? "missing"
    );
  });

  test("rekey onto a key that has a row merges the tabs into that row and closes the other", async () => {
    const harness = keyedRuntime();
    await openChat(harness, "A");
    await openPage(harness, "1");
    await openPage(harness, "2");
    await openChat(harness, "B");
    await openPage(harness, "3");
    await harness.step(() =>
      harness.actions.rekey("rhs", { from: keyOf("A"), to: keyOf("B") })
    );
    expect(harness.rows()).toHaveLength(1);
    expect(harness.rowFor("B")?.tabs).toEqual(["3", "1", "2"]);
    expect(harness.shownRow()).toBe(
      harness.rowFor("B")?.tilesetId ?? "missing"
    );
  });
});

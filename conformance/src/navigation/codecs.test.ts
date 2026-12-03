// History and tileset codecs: versioned JSON that never throws, revalidated against the current catalog
// (spec 4.7.3 tests 13 and 28; val-dune D5, D6; research/01b-dune-navigation.md 2.8, 2.9).

import { describe, expect, test } from "bun:test";

import { type } from "arktype";

import type { Link, TileLayout } from "@/impl/navigation-types";
import { catalogOf, entrypoint, paramsSchema } from "@/support/catalog";
import { navigation } from "@/support/navigation";

const {
  HISTORY_CODEC_VERSION,
  TILESET_CODEC_VERSION,
  decodeHistory,
  encodeHistory,
  encodeTileSet,
  focusedTileTab,
  listTilePanes,
  locationText,
  parseTileSet,
} = navigation;

const doc = entrypoint<{ readonly id: string }>("/features/doc/workspace", {
  params: paramsSchema(type({ id: "string" })),
  tileset: true,
});
const search = entrypoint("/features/search/overlay");
const tiles = entrypoint<{ readonly tilesetId: string }>(
  "/features/tiles/workspace",
  {
    params: paramsSchema(type({ tilesetId: "string" })),
    tileset: "route",
  }
);
const home = entrypoint("/features/home/workspace");
const catalog = catalogOf([doc, search, home, tiles]);

const docText = (id: string) => `workspace:view:doc?{"id":"${id}"}`;
const textsOf = (entries: readonly Readonly<Record<string, unknown>>[]) =>
  entries.map((entry) =>
    entry.workspace === null ? null : locationText(entry.workspace as Link)
  );

describe("history codec", () => {
  const payload = {
    entries: [
      { overlay: null, workspace: null },
      { overlay: null, workspace: docText("a") },
      { overlay: "overlay:overlay:search", workspace: docText("a") },
    ],
    index: 2,
    location: 1,
    version: 1,
  };

  test("13. decode then encode round-trips a valid payload", () => {
    expect(HISTORY_CODEC_VERSION).toBe(1);
    const decoded = decodeHistory(catalog, payload);
    expect(decoded.dropped).toEqual([]);
    expect(decoded.history?.index).toBe(2);
    expect(decoded.history?.entries.map((entry) => entry.key)).toEqual([
      "history-0",
      "history-1",
      "history-2",
    ]);
    expect(
      encodeHistory(catalog, decoded.history ?? { entries: [], index: 0 })
    ).toEqual(payload);
  });

  test("13 and D6. an entry with one bad link is dropped whole; the others stay and the index follows", () => {
    const decoded = decodeHistory(catalog, {
      ...payload,
      entries: [
        { overlay: null, workspace: docText("a") },
        { overlay: null, workspace: "workspace:view:gone" },
        { overlay: null, workspace: docText("c") },
      ],
      index: 2,
    });
    expect(textsOf(decoded.history?.entries ?? [])).toEqual([
      docText("a"),
      docText("c"),
    ]);
    expect(decoded.history?.index).toBe(1);
    expect(decoded.dropped).toEqual([
      {
        kind: "link",
        position: 1,
        reason: "entrypoint",
        surface: "workspace",
        value: "workspace:view:gone",
      },
    ]);
  });

  test("13. a payload of another version decodes to nothing, with a payload drop", () => {
    expect(decodeHistory(catalog, { ...payload, version: 2 })).toEqual({
      dropped: [{ kind: "payload", reason: "version" }],
      history: null,
    });
  });

  test("decoding never throws: each malformed payload names its reason", () => {
    const reasons = [
      null,
      { ...payload, entries: "x" },
      { ...payload, index: 7 },
    ].map((raw) => decodeHistory(catalog, raw).dropped);
    expect(reasons).toEqual([
      [{ kind: "payload", reason: "not-a-record" }],
      [{ kind: "payload", reason: "entries" }],
      [{ kind: "payload", reason: "index" }],
    ]);
  });

  test("a link in the wrong slot, a non-record entry and an unknown openedOver are dropped with their kinds", () => {
    const decoded = decodeHistory(catalog, {
      ...payload,
      entries: [
        { overlay: null, workspace: docText("a") },
        { overlay: docText("b"), workspace: null },
        "not an entry",
        { openedOver: "nowhere", overlay: null, workspace: docText("d") },
      ],
      index: 0,
    });
    expect(textsOf(decoded.history?.entries ?? [])).toEqual([
      docText("a"),
      docText("d"),
    ]);
    expect(decoded.history?.entries[1]?.openedOver).toBeUndefined();
    expect(decoded.dropped).toEqual([
      {
        kind: "link",
        position: 1,
        reason: "surface",
        surface: "overlay",
        value: docText("b"),
      },
      { kind: "entry", position: 2, reason: "not-a-record" },
      { kind: "opened-over", position: 3, value: "nowhere" },
    ]);
  });
});

const layout = (): TileLayout => ({
  focus: "p2",
  id: "t-0000abcd",
  name: "Docs",
  panes: {
    children: [
      {
        active: 1,
        id: "p1",
        kind: "pane",
        tabs: [
          doc.declaration.link({ id: "a" }),
          doc.declaration.link({ id: "b" }),
        ],
        window: "main",
      },
      {
        active: 0,
        id: "p2",
        kind: "pane",
        tabs: [doc.declaration.link({ id: "c" })],
        window: "main",
      },
    ],
    direction: "row",
    kind: "split",
    ratio: 0.5,
  },
  route: tiles.declaration.link({ tilesetId: "t-0000abcd" }),
});

describe("tileset codec", () => {
  test("D5. encodeTileSet keeps a 0.5 ratio and writes tabs and route as location texts", () => {
    expect(TILESET_CODEC_VERSION).toBe(1);
    expect(encodeTileSet(layout())).toEqual({
      focus: "p2",
      id: "t-0000abcd",
      location: 1,
      name: "Docs",
      panes: {
        children: [
          {
            active: 1,
            id: "p1",
            kind: "pane",
            tabs: [docText("a"), docText("b")],
            window: "main",
          },
          {
            active: 0,
            id: "p2",
            kind: "pane",
            tabs: [docText("c")],
            window: "main",
          },
        ],
        direction: "row",
        kind: "split",
        ratio: 0.5,
      },
      route: 'workspace:view:tiles?{"tilesetId":"t-0000abcd"}',
      version: 1,
    });
  });

  test("28. parse(encode(layout)) round-trips", () => {
    const encoded = encodeTileSet(layout());
    const parsed = parseTileSet(catalog, encoded);
    expect(parsed.dropped).toEqual([]);
    expect(encodeTileSet(parsed.layout as TileLayout)).toEqual(encoded);
  });

  test("28. an invalid tab is dropped and active is re-clamped", () => {
    const parsed = parseTileSet(catalog, {
      id: "t-1",
      location: 1,
      name: "One",
      panes: {
        active: 2,
        id: "p1",
        kind: "pane",
        tabs: [docText("a"), "workspace:view:gone", docText("c")],
        window: "main",
      },
      version: 1,
    });
    const [pane] = listTilePanes(parsed.layout?.panes as never);
    expect(pane?.tabs.map((tab) => locationText(tab))).toEqual([
      docText("a"),
      docText("c"),
    ]);
    expect(pane?.active).toBe(1);
    expect(parsed.dropped).toEqual([
      {
        kind: "tab",
        pane: "p1",
        position: 1,
        reason: "entrypoint",
        value: "workspace:view:gone",
      },
    ]);
  });

  test("28. a duplicate pane id drops the whole payload", () => {
    const pane = {
      active: 0,
      id: "p1",
      kind: "pane",
      tabs: [docText("a")],
      window: "main",
    };
    expect(
      parseTileSet(catalog, {
        id: "t-1",
        location: 1,
        name: "Dup",
        panes: { children: [pane, pane], direction: "column", kind: "split" },
        version: 1,
      })
    ).toEqual({
      dropped: [{ kind: "pane", path: [1], reason: "duplicate-id" }],
      layout: null,
    });
  });

  test("a route must be a tileset route naming this tileset id", () => {
    const base = {
      id: "t-1",
      location: 1,
      name: "R",
      panes: { active: 0, id: "p1", kind: "pane", tabs: [], window: "main" },
      version: 1,
    };
    expect(
      parseTileSet(catalog, {
        ...base,
        route: 'workspace:view:tiles?{"tilesetId":"t-2"}',
      }).dropped
    ).toEqual([
      {
        kind: "route",
        reason: "tileset-id",
        value: 'workspace:view:tiles?{"tilesetId":"t-2"}',
      },
    ]);
    expect(
      parseTileSet(catalog, { ...base, route: docText("a") }).dropped
    ).toEqual([{ kind: "route", reason: "not-a-route", value: docText("a") }]);
  });

  test("payload checks: record, version, id, name", () => {
    const panes = {
      active: 0,
      id: "p1",
      kind: "pane",
      tabs: [],
      window: "main",
    };
    const reasons = [
      "nope",
      { id: "t-1", location: 1, name: "x", panes, version: 2 },
      { id: "", location: 1, name: "x", panes, version: 1 },
      { id: "t-1", location: 1, name: 3, panes, version: 1 },
    ].map((raw) => parseTileSet(catalog, raw).dropped);
    expect(reasons).toEqual([
      [{ kind: "payload", reason: "not-a-record" }],
      [{ kind: "payload", reason: "version" }],
      [{ kind: "payload", reason: "id" }],
      [{ kind: "payload", reason: "name" }],
    ]);
  });

  test("listTilePanes walks panes left to right; focusedTileTab is the focused pane's active tab", () => {
    const value = layout();
    expect(listTilePanes(value.panes).map((pane) => pane.id)).toEqual([
      "p1",
      "p2",
    ]);
    expect(
      locationText(focusedTileTab({ focus: "p1", layout: value }) as Link)
    ).toBe(docText("b"));
    expect(focusedTileTab(null)).toBeNull();
  });
});

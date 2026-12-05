// Per-key rows beyond the conformance suite: they never close on their own, and nothing makes them ad hoc.
import { expect, test } from "bun:test";

import { createStore } from "@usespice/core";
import { type } from "arktype";

import { buildCatalogFromModules } from "@/catalog/catalog";
import { declareSurfaces } from "@/catalog/surfaces";
import { defineEntrypoint } from "@/entrypoints/declaration";
import { locationText } from "@/links/link";
import { createNavigationRuntime } from "@/runtime/runtime";
import { listTilePanes } from "@/tiles/panes";

const settle = (): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, 0);
  return promise;
};

const ignore = (): undefined => undefined;
const view = () => Promise.resolve({ default: () => null });

const chat = defineEntrypoint<{ readonly id: string }>({
  params: { "~standard": type({ id: "string" })["~standard"] },
});
const panel = defineEntrypoint<{ readonly tilesetId?: string }>({
  params: { "~standard": type({ "tilesetId?": "string" })["~standard"] },
  tileset: { role: "route", rows: "per-key" },
});
const page = defineEntrypoint<{ readonly url: string }>({
  params: { "~standard": type({ url: "string" })["~standard"] },
  tileset: true,
});

const keyedRuntime = () => {
  const catalog = buildCatalogFromModules(
    [
      {
        module: { default: chat },
        path: "/features/chat/workspace/entrypoint.ts",
      },
      { module: view, path: "/features/chat/workspace/view.tsx" },
      { module: { default: panel }, path: "/features/panel/rhs/entrypoint.ts" },
      { module: view, path: "/features/panel/rhs/view.tsx" },
      { module: { default: page }, path: "/features/page/rhs/entrypoint.ts" },
      { module: view, path: "/features/page/rhs/view.tsx" },
    ],
    {
      surfaces: declareSurfaces(
        { rhs: "single" },
        { follow: { rhs: "workspace" } }
      ),
    }
  );
  return createNavigationRuntime(catalog, {
    facts: createStore({}, { name: "facts" }),
    follow: { rhs: (link) => locationText(link) },
    onEntrypointError: ignore,
  });
};

test("closing the last pane of a per-key row leaves the row with one empty pane", async () => {
  const runtime = keyedRuntime();
  await runtime.actions.open(chat.link({ id: "a" }));
  await runtime.actions.open(page.link({ url: "one" }));
  await settle();
  const [tilesetId] = runtime.tilesets.index.get();
  expect(tilesetId).toBeDefined();
  const tiles = runtime.actions.tileset(tilesetId ?? "");
  tiles.closePane("p1");
  await settle();
  const row = runtime.tilesets.row(tilesetId ?? "").get();
  expect(row?.layout.key).toBe(locationText(chat.link({ id: "a" })) ?? "");
  expect(
    listTilePanes(
      row?.layout.panes ?? {
        active: 0,
        id: "",
        kind: "pane",
        tabs: [],
        window: "",
      }
    )
  ).toEqual([{ active: 0, id: "p1", kind: "pane", tabs: [], window: "main" }]);
});

test("a per-key route's rows come from keys: createTileset refuses its tabs", () => {
  const runtime = keyedRuntime();
  expect(
    runtime.actions.createTileset(page.link({ url: "one" }), {
      active: 0,
      id: "p1",
      kind: "pane",
      tabs: [page.link({ url: "one" })],
      window: "main",
    })
  ).toBeNull();
});

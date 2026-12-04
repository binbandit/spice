// Saved history is untrusted: what decodeHistory refuses beyond the conformance suite (review B6, S3).
import { expect, test } from "bun:test";

import { type } from "arktype";

import { buildCatalogFromModules } from "@/catalog/catalog";
import { declareSurfaces } from "@/catalog/surfaces";
import { defineEntrypoint } from "@/entrypoints/declaration";
import { locationText } from "@/links/link";
import { decodeHistory } from "@/state/history-decode";

const doc = defineEntrypoint<{ readonly id: string }>({
  params: { "~standard": type({ id: "string" })["~standard"] },
  tileset: true,
});
const panel = defineEntrypoint();
const view = () => Promise.resolve({ default: () => null });
const catalog = buildCatalogFromModules(
  [
    { module: { default: doc }, path: "/features/doc/workspace/entrypoint.ts" },
    { module: view, path: "/features/doc/workspace/view.tsx" },
    { module: { default: panel }, path: "/features/tools/panel/entrypoint.ts" },
    { module: view, path: "/features/tools/panel/view.tsx" },
  ],
  {
    surfaces: declareSurfaces(
      { panel: "stack", rhs: "single" },
      { follow: { rhs: "workspace" } }
    ),
  }
);
const docText = (id: string) => locationText(doc.link({ id })) ?? "";
const payload = (entries: readonly unknown[], extra: object = {}) => ({
  entries,
  index: 0,
  location: 1,
  version: 1,
  ...extra,
});

test.each([
  ["an empty pane", { index: 0, pane: "", tab: null }],
  [
    "a tab that is not a location",
    { index: 0, pane: "p1", tab: "not a location" },
  ],
  ["a negative index", { index: -3, pane: "p1", tab: null }],
  ["an empty preview", { index: 0, pane: "p1", preview: "", tab: null }],
])("a tiles focus with %s is dropped, and the entry kept", (_label, focus) => {
  const decoded = decodeHistory(
    catalog,
    payload([{ tiles: { t1: focus }, workspace: docText("a") }])
  );
  expect(decoded.history?.entries).toHaveLength(1);
  expect(decoded.history?.entries[0]?.tiles).toBeUndefined();
  expect(decoded.dropped.map((drop) => drop.kind)).toEqual(["tiles"]);
});

test("a focus tab is stored as the canonical location text", () => {
  const decoded = decodeHistory(
    catalog,
    payload([
      {
        tiles: {
          t1: {
            index: 0,
            pane: "p1",
            tab: 'workspace:view:doc?{ "id" : "a" }',
          },
        },
        workspace: null,
      },
    ])
  );
  expect(decoded.history?.entries[0]?.tiles?.t1?.tab).toBe(docText("a"));
});

test("a stack slot saved as a single text is not a list", () => {
  const decoded = decodeHistory(
    catalog,
    payload([{ panel: "panel:panel:tools", workspace: null }])
  );
  expect(decoded.history).toBeNull();
  expect(decoded.dropped).toEqual([
    {
      kind: "link",
      position: 0,
      reason: "not-a-list",
      surface: "panel",
      value: "panel:panel:tools",
    },
  ]);
});

test("a follow row with an empty key is dropped", () => {
  const decoded = decodeHistory(
    catalog,
    payload([{ workspace: null }], {
      follow: {
        rhs: [
          ["", null],
          ["k", null],
        ],
      },
    })
  );
  expect(decoded.history?.follow?.rhs).toEqual([["k", null]]);
  expect(decoded.dropped).toEqual([
    { kind: "follow", surface: "rhs", value: ["", null] },
  ]);
});

test("the index lands on the last surviving entry at or before the saved one", () => {
  const decoded = decodeHistory(
    catalog,
    payload(
      [
        { workspace: docText("a") },
        { workspace: "workspace:view:gone" },
        { workspace: docText("c") },
      ],
      {
        index: 1,
      }
    )
  );
  expect(decoded.history?.index).toBe(0);
  expect(decoded.history?.entries.map((entry) => entry.key)).toEqual([
    "history-0",
    "history-1",
  ]);
});

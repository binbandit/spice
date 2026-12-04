// History windows and steps: what the conformance suite does not pin down.
import { expect, test } from "bun:test";

import { type } from "arktype";

import { buildCatalogFromModules } from "@/catalog/catalog";
import { defineEntrypoint } from "@/entrypoints/declaration";
import { locationText } from "@/links/link";
import { topOf } from "@/state/committed";
import {
  createEntry,
  entryCommitted,
  HISTORY_LIMIT,
  historyKey,
  stepTarget,
} from "@/state/history";
import { createNavigationStore } from "@/state/store";
import type { HistoryEntry } from "@/state/types";

// Params schemas must be objects; arktype's are callable, so its `~standard` goes in a plain one.
const chat = defineEntrypoint<{ readonly id: string }>({
  params: { "~standard": type({ id: "string" })["~standard"] },
});
const catalog = buildCatalogFromModules([
  { module: { default: chat }, path: "/features/chat/workspace/entrypoint.ts" },
  {
    module: () => Promise.resolve({ default: () => null }),
    path: "/features/chat/workspace/view.tsx",
  },
]);
const storeOf = () =>
  createNavigationStore(
    catalog.surfaces,
    { overlay: null, workspace: null },
    { keyOf: () => null }
  );
const shown = (at: HistoryEntry | undefined) =>
  at === undefined
    ? null
    : locationText(topOf(entryCommitted(at, "workspace")));
const entry = (id: string) =>
  createEntry(
    historyKey(0),
    { overlay: null, workspace: chat.link({ id }) },
    undefined,
    undefined
  );

test("a boot install that does not fit starts at the saved current entry and keeps what follows (review B4)", () => {
  const store = storeOf();
  for (const id of Array.from(
    { length: 44 },
    (_, index) => `live${String(index)}`
  )) {
    store.dispatch({ history: "push", kind: "open", link: chat.link({ id }) });
  }
  const head = store.getCanonicalSnapshot().history.index + 1;
  const saved = Array.from({ length: 10 }, (_, index) =>
    entry(`s${String(index)}`)
  );
  store.dispatch({ entries: saved, index: 2, kind: "install-history" });
  const { history } = store.getCanonicalSnapshot();
  expect(history.entries).toHaveLength(HISTORY_LIMIT);
  expect(shown(history.entries[history.index])).toBe(
    'workspace:view:chat?{"id":"s2"}'
  );
  expect(history.entries.slice(head).map(shown)).toEqual(
    ["s2", "s3", "s4", "s5", "s6"].map(
      (id) => `workspace:view:chat?{"id":"${id}"}`
    )
  );
});

test("near the end of the saved entries the window moves back to stay full", () => {
  const store = storeOf();
  const saved = Array.from({ length: 80 }, (_, index) =>
    entry(`n${String(index)}`)
  );
  store.dispatch({ entries: saved, index: 79, kind: "install-history" });
  const { history } = store.getCanonicalSnapshot();
  expect(history.entries).toHaveLength(HISTORY_LIMIT);
  expect(shown(history.entries[history.index])).toBe(
    'workspace:view:chat?{"id":"n79"}'
  );
  expect(history.index).toBe(HISTORY_LIMIT - 1);
});

test("a step skips entries that show the same as the current one", () => {
  const store = storeOf();
  store.dispatch({
    entries: [entry("a"), entry("b"), entry("b")],
    index: 2,
    kind: "install-history",
  });
  const { history, kinds } = store.getCanonicalSnapshot();
  const back = stepTarget(history, -1, kinds);
  expect(back).not.toBeNull();
  expect(shown(history.entries[back ?? -1])).toBe(
    'workspace:view:chat?{"id":"a"}'
  );
});

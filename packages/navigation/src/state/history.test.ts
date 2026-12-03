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

test("a boot install that does not fit keeps the saved current entry and the ones before it", () => {
  const store = storeOf();
  const saved = Array.from({ length: 80 }, (_, index) =>
    entry(`n${String(index)}`)
  );
  store.dispatch({ entries: saved, index: 60, kind: "install-history" });
  const { history } = store.getCanonicalSnapshot();
  expect(history.entries).toHaveLength(HISTORY_LIMIT);
  const current = history.entries[history.index];
  expect(shown(current)).toBe('workspace:view:chat?{"id":"n60"}');
  // Everything after the current entry was dropped first: going back matters more than going forward.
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

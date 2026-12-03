import { expect, test } from "bun:test";

import { buildCatalogFromModules } from "@/catalog/catalog";
import { declareSurfaces } from "@/catalog/surfaces";
import { defineEntrypoint } from "@/entrypoints/declaration";
import { createNavigationStore } from "@/state/store";

const view = () => Promise.resolve({ default: () => null });
const help = defineEntrypoint();
const search = defineEntrypoint();
const surfaces = declareSurfaces({}, { retain: { overlay: 1 } });
buildCatalogFromModules(
  [
    { module: { default: help }, path: "/features/help/overlay/entrypoint.ts" },
    { module: view, path: "/features/help/overlay/view.tsx" },
    {
      module: { default: search },
      path: "/features/search/overlay/entrypoint.ts",
    },
    { module: view, path: "/features/search/overlay/view.tsx" },
  ],
  { surfaces }
);

test("forget-recent empties every retained recent, and changes nothing when there is none", () => {
  const store = createNavigationStore(
    surfaces,
    { overlay: null, workspace: null },
    { keyOf: () => null }
  );
  store.dispatch({ history: "push", kind: "open", link: help.link() });
  store.dispatch({ history: "push", kind: "open", link: search.link() });
  expect(store.getCanonicalSnapshot().recent.overlay).toHaveLength(1);
  store.dispatch({ kind: "forget-recent" });
  const forgotten = store.getCanonicalSnapshot();
  expect(forgotten.recent.overlay).toEqual([]);
  store.dispatch({ kind: "forget-recent" });
  expect(store.getCanonicalSnapshot()).toBe(forgotten);
});

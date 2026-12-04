// A runtime shows in devtools as an app: its location, its catalog, and a way to open a location.
import { afterEach, expect, test } from "bun:test";

import { createStore, DEVTOOLS_HOOK_GLOBAL } from "@usespice/core";
import type { AppTarget, DevtoolsTarget } from "@usespice/core";

import { buildCatalogFromModules } from "@/catalog/catalog";
import { defineEntrypoint } from "@/entrypoints/declaration";
import { createNavigationRuntime } from "@/runtime/runtime";

const settle = (): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, 0);
  return promise;
};

afterEach(() => {
  Reflect.deleteProperty(globalThis, DEVTOOLS_HOOK_GLOBAL);
});

test("a runtime registers an app target that reads and opens locations", async () => {
  const apps: AppTarget[] = [];
  Object.assign(globalThis, {
    [DEVTOOLS_HOOK_GLOBAL]: {
      register: (target: DevtoolsTarget) => {
        if (target.kind === "app") {
          apps.push(target);
        }
        return () => {};
      },
      version: 1,
    },
  });
  const files = defineEntrypoint();
  const catalog = buildCatalogFromModules([
    {
      module: { default: files },
      path: "/features/files/workspace/entrypoint.ts",
    },
    {
      module: () => Promise.resolve({ default: () => null }),
      path: "/features/files/workspace/view.tsx",
    },
  ]);
  createNavigationRuntime(catalog, {
    facts: createStore({}, { name: "facts" }),
    name: "notes",
    onEntrypointError: () => {},
  });
  const [app] = apps;
  expect(app?.name).toBe("notes");
  expect(app?.entrypoints?.()).toEqual([
    { id: "view:files", surface: "workspace" },
  ]);
  let changes = 0;
  app?.watchLocation?.(() => {
    changes += 1;
  });
  expect(await app?.openLocation?.("workspace:view:files")).toBe("presented");
  await settle();
  expect(changes).toBeGreaterThan(0);
  expect(app?.currentLocation()).toMatchObject({
    slots: [
      { committed: null, kind: "single", name: "overlay", pending: null },
      {
        committed: "workspace:view:files",
        kind: "single",
        name: "workspace",
        pending: null,
      },
    ],
  });
  expect(app?.openLocation?.("nowhere")).toEqual({
    ok: false,
    reason: "grammar",
  });
});

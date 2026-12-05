import { expect, test } from "bun:test";

import { CATALOG_MODULE, spice } from "@/vite/plugin";

test("the catalog module globs eager declarations and lazy views under the root", () => {
  const plugin = spice({ root: "app/" });
  const resolved = plugin.resolveId(CATALOG_MODULE);
  expect(resolved).not.toBeNull();
  expect(plugin.resolveId("react")).toBeNull();
  const source = plugin.load(resolved ?? "") ?? "";
  expect(source).toContain(
    'import.meta.glob(["/app/**/entrypoint.ts","/app/**/card.ts","/app/**/loading.tsx","/app/**/error.tsx"], { eager: true })'
  );
  expect(source).toContain(
    'import.meta.glob(["/app/**/view.tsx","/app/**/layout.tsx"])'
  );
  expect(plugin.load("/app/other.ts")).toBeNull();
});

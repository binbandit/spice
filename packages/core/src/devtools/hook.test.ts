// The devtools hook: what registers when a hook is installed, and that nothing does without one.
import { afterEach, expect, test } from "bun:test";

import { DEVTOOLS_HOOK_GLOBAL } from "@/brand";
import type { DevtoolsTarget } from "@/devtools/hook";
import { createStores, declareStore } from "@/registry/declare";
import { createDerivedStore } from "@/store/derived";
import { createResourceStore } from "@/store/resource/resource";
import { createStore } from "@/store/store";

const installHook = () => {
  const targets: DevtoolsTarget[] = [];
  const released: string[] = [];
  Object.assign(globalThis, {
    [DEVTOOLS_HOOK_GLOBAL]: {
      register: (target: DevtoolsTarget) => {
        targets.push(target);
        return () => released.push(target.kind);
      },
      version: 1,
    },
  });
  return { released, targets };
};

afterEach(() => {
  Reflect.deleteProperty(globalThis, DEVTOOLS_HOOK_GLOBAL);
});

test("stores made before a hook exists stay unregistered, and their declarations record no site", () => {
  createStore(0, { name: "early" });
  const declaration = declareStore({
    create: () => ({}),
    dependencies: [],
    name: "quiet",
  });
  const { targets } = installHook();
  expect(targets).toEqual([]);
  createStores([declaration], {});
  const [registry] = targets;
  expect(
    registry?.kind === "stores" && registry.declaredAt(declaration)
  ).toBeNull();
});

test("named stores, resources, derived stores and registries register; unnamed stores do not", () => {
  const { released, targets } = installHook();
  const count = createStore(1, { name: "count", onDispose: () => {} });
  createStore(0);
  createResourceStore({ name: "doc", read: () => Promise.resolve("x") });
  const double = createDerivedStore({
    name: "double",
    read: (get) => get(count) * 2,
  });
  const declaration = declareStore({
    create: () => ({}),
    dependencies: [],
    name: "handles",
  });
  const stores = createStores([declaration], {});
  expect(
    targets.map((target) => [
      target.kind,
      "name" in target ? target.name : null,
    ])
  ).toEqual([
    ["store", "count"],
    ["store", "doc"],
    ["derived-store", "double"],
    ["stores", null],
  ]);

  const [store, , derived, registry] = targets;
  const stop = count.subscribe(() => {});
  expect(store?.kind === "store" && store.subscribers()).toBe(1);
  stop();
  expect(derived?.kind === "derived-store" && derived.inspect()).toMatchObject({
    recomputes: 0,
    state: "stale",
  });
  expect(double.get()).toBe(2);
  expect(derived?.kind === "derived-store" && derived.inspect()).toMatchObject({
    recomputes: 1,
    state: "computed",
    value: 2,
    version: 0,
  });
  expect(
    registry?.kind === "stores" && registry.declaredAt(declaration)
  ).toContain("hook.test");

  count.dispose();
  stores.dispose();
  expect(released).toEqual(["store", "stores"]);
});

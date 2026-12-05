// The preload hook: its real failures are reported, its abort by a newer navigation is not (review B5).
import { expect, test } from "bun:test";

import { createStore } from "@usespice/core";

import { buildCatalogFromModules } from "@/catalog/catalog";
import { defineEntrypoint } from "@/entrypoints/declaration";
import type { EntrypointError } from "@/runtime/errors";
import { createNavigationRuntime } from "@/runtime/runtime";

const settle = (): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, 0);
  return promise;
};

const view = () => Promise.resolve({ default: () => null });

const runtimeWith = (preload: (signal: AbortSignal) => Promise<void>) => {
  const hold = Promise.withResolvers<undefined>();
  const slow = defineEntrypoint({
    loader: () => hold.promise,
    preload: (_link, { signal }) => preload(signal),
  });
  const other = defineEntrypoint();
  const catalog = buildCatalogFromModules([
    {
      module: { default: slow },
      path: "/features/slow/workspace/entrypoint.ts",
    },
    { module: view, path: "/features/slow/workspace/view.tsx" },
    {
      module: { default: other },
      path: "/features/other/workspace/entrypoint.ts",
    },
    { module: view, path: "/features/other/workspace/view.tsx" },
  ]);
  const errors: EntrypointError[] = [];
  const runtime = createNavigationRuntime(catalog, {
    facts: createStore({}, { name: "facts" }),
    onEntrypointError: (error) => errors.push(error),
  });
  return { errors, hold, other, runtime, slow };
};

test("a preload that rejects because a newer open aborted it is not an error", async () => {
  const { errors, hold, other, runtime, slow } = runtimeWith((signal) => {
    // Honors its signal, as the contract asks: it rejects once aborted.
    const { promise, reject } = Promise.withResolvers<undefined>();
    signal.addEventListener("abort", () => reject(new Error("aborted")));
    return promise;
  });
  const first = runtime.actions.open(slow.link());
  await settle();
  await runtime.actions.open(other.link());
  hold.resolve(undefined);
  await first;
  await settle();
  expect(errors).toEqual([]);
});

test("a preload that fails on its own is reported", async () => {
  const failure = new Error("preload broke");
  const { errors, hold, runtime, slow } = runtimeWith(() =>
    Promise.reject(failure)
  );
  const opening = runtime.actions.open(slow.link());
  hold.resolve(undefined);
  await opening;
  await settle();
  expect(errors).toEqual([
    {
      entrypointId: "view:slow",
      error: failure,
      phase: "preload",
      surface: "workspace",
    },
  ]);
});

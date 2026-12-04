// Presented slots are typed from the app's own surfaces: single slots a link or nothing, stacks a list.
import { expect, expectTypeOf, test } from "bun:test";

import { createStore } from "@usespice/core";

import { createSpiceApp } from "@/app";
import { declareSurfaces } from "@/catalog/surfaces";
import { defineEntrypoint } from "@/entrypoints/declaration";
import type { LinkOf, ParamsOf, PreloadedOf } from "@/entrypoints/types";
import type { Link } from "@/links/link";
import type { ViewPropsOf } from "@/react/props";

const view = () => Promise.resolve({ default: () => null });

test("an app's presented state types and fills each slot by its kind", async () => {
  const tool = defineEntrypoint();
  const app = createSpiceApp(
    [
      {
        module: { default: tool },
        path: "/features/tools/panel/entrypoint.ts",
      },
      { module: view, path: "/features/tools/panel/view.tsx" },
    ],
    {
      navigation: {
        facts: createStore({}, { name: "facts" }),
        onEntrypointError: () => {},
      },
      surfaces: declareSurfaces({ panel: "stack" }),
    }
  );
  const before = app.runtime.store.getState();
  expectTypeOf(before.workspace).toEqualTypeOf<Link | null>();
  expectTypeOf(before.panel).toEqualTypeOf<readonly Link[]>();
  // @ts-expect-error a slot the app does not declare
  expect(before.sidebar).toBeUndefined();
  expect(before.panel).toEqual([]);
  expect(before.workspace).toBeNull();
  await app.runtime.actions.open(tool.link());
  expect(app.runtime.store.getState().panel).toEqual([tool.link()]);
});

test("types app code needs derive from a declaration", () => {
  const chat = defineEntrypoint<
    { readonly id: string },
    { readonly title: string }
  >();
  expectTypeOf<LinkOf<typeof chat>>().toEqualTypeOf<
    Link<{ readonly id: string }>
  >();
  expectTypeOf<ParamsOf<typeof chat>>().toEqualTypeOf<{
    readonly id: string;
  }>();
  expectTypeOf<PreloadedOf<typeof chat>>().toEqualTypeOf<{
    readonly title: string;
  }>();
  expectTypeOf<ViewPropsOf<typeof chat>["preloaded"]>().toEqualTypeOf<{
    readonly title: string;
  }>();
});

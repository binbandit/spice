// Links, location texts, catalog discovery and surfaces (spec 4.7.3 tests 1-5; research/01b-dune-navigation.md
// 2.1-2.3). Catalog discovery runs on plain module records, the shape `import.meta.glob` produces, without Vite.

import { describe, expect, test } from "bun:test";

import type { StandardSchemaV1 } from "@standard-schema/spec";
import { type } from "arktype";

import type { ParseFailure } from "@/impl/navigation-types";
import { brand } from "@/support/brand";
import {
  catalogOf,
  entrypoint,
  entrypointModules,
  paramsSchema,
} from "@/support/catalog";
import { navigation } from "@/support/navigation";

const {
  CatalogValidationError,
  buildCatalogFromModules,
  declareSurfaces,
  defineEntrypoint,
  locationText,
  parseLocation,
  sameLink,
} = navigation;

const thrown = (run: () => unknown): Error => {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error("expected a throw");
};

describe("links", () => {
  const chat = entrypoint<{
    readonly a?: number | undefined;
    readonly b?: number;
    readonly c?: number;
    readonly at?: Date;
  }>("/features/chat/workspace");
  catalogOf([chat]);

  test("1. params canonicalize: sorted keys, undefined dropped, -0 as 0; the params are frozen", () => {
    const messy = chat.declaration.link({ a: undefined, b: 1, c: -0 });
    const tidy = chat.declaration.link({ b: 1, c: 0 });
    expect(locationText(messy)).toBe('workspace:view:chat?{"b":1,"c":0}');
    expect(locationText(messy)).toBe(locationText(tidy));
    expect(Object.isFrozen(messy)).toBe(true);
    expect(Object.isFrozen(messy.params)).toBe(true);
    expect(sameLink(messy, tidy)).toBe(true);
    expect(messy).toEqual({
      entrypointId: "view:chat",
      params: { b: 1, c: 0 },
      surface: "workspace",
    });
  });

  test("a link without params has the bare text; uri returns the text and is checks the declaration", () => {
    const link = chat.declaration.link();
    expect(locationText(link)).toBe("workspace:view:chat");
    expect(chat.declaration.uri({ b: 2 })).toBe('workspace:view:chat?{"b":2}');
    expect(chat.declaration.is(link)).toBe(true);
    expect(
      chat.declaration.is({
        entrypointId: "view:chat",
        params: undefined,
        surface: "workspace",
      })
    ).toBe(false);
    expect(
      sameLink(link, {
        entrypointId: "view:chat",
        params: undefined,
        surface: "workspace",
      })
    ).toBe(false);
  });

  test("2. link() before discovery throws EntrypointLinkBeforeDiscoveryError", () => {
    const lonely = defineEntrypoint();
    const error = thrown(() => lonely.link());
    expect([error.name, error.message]).toEqual([
      "EntrypointLinkBeforeDiscoveryError",
      "Entrypoint links are available after catalog discovery",
    ]);
  });

  test("2. uri() with non-plain params throws EntrypointLinkWithoutIdentityError; link() still returns a link", () => {
    const error = thrown(() => chat.declaration.uri({ at: new Date(0) }));
    expect([error.name, error.message]).toEqual([
      "EntrypointLinkWithoutIdentityError",
      "A location text needs params that are plain data",
    ]);
    const link = chat.declaration.link({ at: new Date(0) });
    expect(link.entrypointId).toBe("view:chat");
    expect(locationText(link)).toBeNull();
  });
});

describe("location texts", () => {
  const asyncSchema: StandardSchemaV1<unknown, unknown> = {
    "~standard": {
      validate: (value) => Promise.resolve({ value }),
      vendor: "test",
      version: 1,
    },
  };
  const session = entrypoint("/features/session/workspace", {
    params: paramsSchema(type({ id: "string" })),
  });
  const plain = entrypoint("/features/plain/workspace");
  const slow = entrypoint("/features/slow/workspace", { params: asyncSchema });
  const catalog = catalogOf([session, plain, slow]);

  test("parseLocation reads a valid text back into the same link", () => {
    const text = 'workspace:view:session?{"id":"s1"}';
    const parsed = parseLocation(catalog, text);
    expect(parsed).toMatchObject({
      link: { entrypointId: "view:session", params: { id: "s1" } },
      ok: true,
      text,
    });
    expect(
      parsed.ok && sameLink(parsed.link, session.declaration.link({ id: "s1" }))
    ).toBe(true);
  });

  test("3. parseLocation reports each failure reason", () => {
    const cases: [unknown, ParseFailure][] = [
      [7, "not-a-string"],
      ["", "empty"],
      [`workspace:view:plain?${"x".repeat(4100)}`, "over-length"],
      ["workspace view:plain", "grammar"],
      ["nowhere:view:plain", "surface"],
      ["overlay:view:plain", "entrypoint"],
      ["workspace:view:missing", "entrypoint"],
      ['workspace:view:plain?{"a":1}', "params-undeclared"],
      ["workspace:view:session?{nope", "params-json"],
      ['workspace:view:session?{"id":1}', "params-schema"],
      ['workspace:view:slow?{"a":1}', "params-async-schema"],
    ];
    expect(
      cases.map(([text]) => {
        const parsed = parseLocation(catalog, text);
        return parsed.ok ? "ok" : parsed.reason;
      })
    ).toEqual(cases.map(([, reason]) => reason));
  });

  test("a schema failure carries the schema's issues", () => {
    const parsed = parseLocation(catalog, 'workspace:view:session?{"id":1}');
    expect(parsed.ok).toBe(false);
    expect(parsed.ok ? [] : (parsed.issues ?? []).length).toBeGreaterThan(0);
  });
});

describe("discovery", () => {
  const surfaces = declareSurfaces({ rhs: "single" });

  test("4. ids derive from the feature folder and slot: view:, overlay:, and the slot name otherwise", () => {
    const catalog = catalogOf(
      [
        entrypoint("/features/chat/workspace"),
        entrypoint("/features/chat/workspace/agent"),
        entrypoint("/features/search/overlay"),
        entrypoint("/features/browser/rhs"),
        entrypoint("/features/settings/workspace", { id: "view:prefs" }),
      ],
      surfaces
    );
    expect(catalog.entrypoints.map((entry) => entry.id)).toEqual(
      [
        "rhs:browser",
        "view:chat",
        "view:chat/agent",
        "view:prefs",
        "overlay:search",
      ].toSorted()
    );
    expect(catalog.entrypointsById["view:chat/agent"]).toMatchObject({
      feature: "chat",
      label: "Agent",
      path: ["view:chat", "view:chat/agent"],
      sourcePath: "/features/chat/workspace/agent/entrypoint.ts",
      surface: "workspace",
    });
    expect(Object.isFrozen(catalog.entrypointsById["view:chat"])).toBe(true);
  });

  test("4. one CatalogValidationError lists every problem: duplicate id, missing view.tsx, route.ts near-miss", () => {
    const first = entrypoint("/features/one/workspace", { id: "view:same" });
    const second = entrypoint("/features/two/workspace", { id: "view:same" });
    const noView = defineEntrypoint();
    const error = thrown(() =>
      buildCatalogFromModules([
        ...first.modules,
        ...second.modules,
        {
          module: { default: noView },
          path: "/features/three/workspace/entrypoint.ts",
        },
        {
          module: { default: () => null },
          path: "/features/one/workspace/route.ts",
        },
      ])
    );
    expect(error).toBeInstanceOf(CatalogValidationError);
    expect(error.name).toBe("CatalogValidationError");
    expect(error.message).toStartWith(
      `${brand.name} entrypoint catalog validation failed with 3 errors:`
    );
    expect(error.message).toContain('Duplicate entrypoint id "view:same"');
    expect(error.message).toContain(
      'is missing lazy sibling "/features/three/workspace/view.tsx"; add view.tsx'
    );
    expect(error.message).toContain(
      `${brand.name} features have no route files`
    );
  });

  test("a nested entrypoint needs a parent entrypoint one folder up", () => {
    const error = thrown(() =>
      catalogOf([entrypoint("/features/chat/workspace/agent")])
    );
    expect(error.message).toContain(
      "/features/chat/workspace/agent/entrypoint.ts is nested beneath a missing parent entrypoint"
    );
  });

  test("index entrypoints declare no params, availability, parent or loader", () => {
    const parent = entrypoint("/features/home/workspace");
    const nestedIndex = defineEntrypoint({ index: true });
    const error = thrown(() =>
      buildCatalogFromModules([
        ...parent.modules,
        ...entrypointModules(
          "/features/home/workspace/child",
          nestedIndex as never
        ),
      ])
    );
    expect(error.message).toContain(
      "declares index: true beside params, an availability policy, or a parent entrypoint"
    );
  });

  test("entrypoint params must be an object-valued Standard Schema: a callable schema is refused", () => {
    const error = thrown(() =>
      catalogOf([
        entrypoint("/features/typed/workspace", {
          params: type({ id: "string" }),
        }),
      ])
    );
    expect(error.message).toContain(
      '/features/typed/workspace/entrypoint.ts entrypoint params must be a Standard Schema: an object whose "~standard" property has version 1 and a validate function'
    );
  });

  test("eager siblings must default-export components and lazy siblings must be loader functions", () => {
    const home = defineEntrypoint();
    const error = thrown(() =>
      buildCatalogFromModules([
        {
          module: { default: home },
          path: "/features/home/workspace/entrypoint.ts",
        },
        {
          module: { default: () => null },
          path: "/features/home/workspace/view.tsx",
        },
        {
          module: { notDefault: true },
          path: "/features/home/workspace/loading.tsx",
        },
      ])
    );
    expect(error.message).toContain(
      "/features/home/workspace/view.tsx lazy module must be a loader function"
    );
    expect(error.message).toContain(
      "/features/home/workspace/loading.tsx must default-export a component function"
    );
  });

  test("the catalog is deep-frozen", () => {
    const catalog = catalogOf([entrypoint("/features/chat/workspace")]);
    expect(Object.isFrozen(catalog)).toBe(true);
    expect(Object.isFrozen(catalog.entrypoints)).toBe(true);
    expect(Object.isFrozen(catalog.entrypointsById)).toBe(true);
  });
});

describe("surfaces", () => {
  test("declareSurfaces adds slots beside the frozen workspace and overlay defaults", () => {
    const surfaces = declareSurfaces({ panel: "stack", rhs: "single" });
    expect(surfaces).toEqual({
      overlay: "single",
      panel: "stack",
      rhs: "single",
      workspace: "single",
    });
    expect(Object.isFrozen(surfaces)).toBe(true);
  });

  test("5. declareSurfaces rejects invalid slots and options with explicit messages", () => {
    const messages = [
      () =>
        declareSurfaces({ panel: "stack" }, { follow: { panel: "workspace" } }),
      () =>
        declareSurfaces(
          { a: "single", b: "single" },
          { follow: { a: "b", b: "workspace" } }
        ),
      () => declareSurfaces({ rhs: "single" }, { keep: { rhs: {} } }),
      () =>
        declareSurfaces({ rhs: "single" }, { persist: { rhs: "no" as never } }),
      () => declareSurfaces({ history: "single" }),
      () => declareSurfaces({ workspace: "single" }),
      () => declareSurfaces({ Bad: "single" }),
      () => declareSurfaces({ rhs: "double" as never }),
    ].map((declare) => {
      const error = thrown(declare);
      expect(error).toBeInstanceOf(TypeError);
      return error.message;
    });
    expect(messages).toEqual([
      "follow.panel names a stack slot; only a single slot can follow",
      'follow.a names "b", which follows another slot; a followed slot cannot be followed',
      "keep.rhs sets neither max nor idleMs; set one or both",
      'persist.rhs is "no"; persist takes a boolean',
      'Slot name "history" is reserved; NavigationState and NavigationHistoryEntry hold "key", "recent", "pending", "history", "tiles", "cause" beside the slots',
      'Slot "workspace" is a default slot; declare only the slots beyond workspace and overlay',
      'Slot name "Bad" must match ^[a-z][a-z0-9-]{0,31}$',
      'Slot "rhs" has kind "double"; a slot is "single" or "stack"',
    ]);
  });

  test("an entrypoint under an undeclared slot folder fails discovery", () => {
    const error = thrown(() =>
      catalogOf([entrypoint("/features/browser/rhs")])
    );
    expect(error.message).toContain("which is not a declared slot");
  });
});

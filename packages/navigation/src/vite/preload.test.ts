import { expect, test } from "bun:test";

import { PRELOAD_MANIFEST } from "@/brand";
import { preloadGroups } from "@/browser/preload";
import { spice } from "@/vite/plugin";

const chunk = (
  name: string,
  imports: readonly string[] = [],
  css: readonly string[] = []
) =>
  ({
    fileName: `assets/${name}.js`,
    name,
    imports,
    facadeModuleId: `/root/src/${name}.tsx`,
    type: "chunk",
    viteMetadata: { importedCss: new Set(css) },
  }) as const;

test("a configured plugin emits custom groups with static shared JS and CSS exactly once", () => {
  expect(spice().generateBundle).toBeUndefined();
  const plugin = spice({
    preloadGroups: {
      "editor-tools": ["edit", "src/view.tsx"],
      reader: ["view"],
    },
  });
  const assets: { fileName: string; source: string }[] = [];
  plugin.generateBundle?.call(
    {
      emitFile: (asset) => {
        assets.push(asset);
        return "id";
      },
    },
    {},
    {
      "assets/edit.js": chunk(
        "edit",
        ["assets/common.js", "assets/common.js"],
        ["assets/edit.css"]
      ),
      "assets/view.js": chunk(
        "view",
        ["assets/common.js"],
        ["assets/common.css"]
      ),
      "assets/common.js": chunk(
        "common",
        ["assets/vendor.js"],
        ["assets/common.css"]
      ),
      "assets/vendor.js": chunk("vendor", ["assets/common.js"]),
      "assets/unrelated.js": chunk("unrelated"),
    }
  );
  expect(assets).toHaveLength(1);
  expect(assets[0]?.fileName).toBe(PRELOAD_MANIFEST);
  expect(JSON.parse(assets[0]?.source ?? "")).toEqual({
    "editor-tools": [
      "assets/common.css",
      "assets/common.js",
      "assets/edit.css",
      "assets/edit.js",
      "assets/vendor.js",
      "assets/view.js",
    ],
    reader: [
      "assets/common.css",
      "assets/common.js",
      "assets/vendor.js",
      "assets/view.js",
    ],
  });
});

const nestedPage = () => {
  const page = document.implementation.createHTMLDocument();
  const base = page.createElement("base");
  base.href = "https://example.org/deep/app/";
  page.head.append(base);
  return page;
};

test("groups resolve relative to the page base and deduplicate normalized hints across calls", async () => {
  const page = nestedPage();
  const manifest = {
    selected: [
      "assets/shared.css",
      "./assets/main.js",
      "assets/../assets/shared.css",
      "assets/icon.svg",
    ],
    more: [
      "assets/main.js",
      "assets/shared.css",
      "assets/new.js?v=2",
      "assets/chunk.mjs",
    ],
    unused: ["unused.js"],
  };
  const loads: string[] = [];
  const options = {
    document: page,
    fetch: (url: string) => {
      loads.push(url);
      return Promise.resolve(Response.json(manifest));
    },
  };
  expect(await preloadGroups(["selected", "more", "missing"], options)).toEqual(
    manifest
  );
  await preloadGroups(["more"], options);
  expect(loads[0]).toBe(`https://example.org/deep/app/${PRELOAD_MANIFEST}`);
  expect(
    [...page.head.querySelectorAll("link")].map((link) => [
      link.rel,
      link.as,
      link.crossOrigin,
      link.href,
    ])
  ).toEqual([
    ["preload", "style", "", "https://example.org/deep/app/assets/shared.css"],
    ["modulepreload", "", "", "https://example.org/deep/app/assets/main.js"],
    ["modulepreload", "", "", "https://example.org/deep/app/assets/new.js?v=2"],
    ["modulepreload", "", "", "https://example.org/deep/app/assets/chunk.mjs"],
  ]);
});

test("missing, malformed and slow manifests are optional, even when fetch ignores abort", async () => {
  const page = nestedPage();
  expect(
    await preloadGroups(["a"], {
      document: page,
      fetch: () => Promise.resolve(new Response(null, { status: 404 })),
    })
  ).toEqual({});
  expect(
    await preloadGroups(["a"], {
      document: page,
      fetch: () => Promise.resolve(Response.json({ a: [1] })),
    })
  ).toEqual({});
  const slow = Promise.withResolvers<Response>();
  expect(
    await preloadGroups(["a"], {
      document: page,
      fetch: () => slow.promise,
      timeoutMs: 1,
    })
  ).toEqual({});
  slow.resolve(Response.json({ a: ["late.js"] }));
  await slow.promise;
  expect(page.head.querySelectorAll("link")).toHaveLength(0);
});

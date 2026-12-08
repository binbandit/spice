// One page tree over the repository's own Markdown: the README as the introduction, docs/** as the guide, and
// every package README under Packages. Nothing is copied; the collections point at the files in place.
import { readFileSync } from "node:fs";

import type * as PageTree from "fumadocs-core/page-tree";
import { loader, update } from "fumadocs-core/source";
import type { MetaData, VirtualFile } from "fumadocs-core/source";
import { pageSchema } from "fumadocs-core/source/schema";
import { applyMdxPreset } from "fumadocs-mdx/config";
import { defineCollections } from "fumadocs-mdx/macro";
import { z } from "zod";

import { describe, remarkRepoMarkdown } from "@/lib/markdown";
import { docsRoute } from "@/lib/shared";
import { shikiThemes } from "@/lib/shiki";

const schema = ({ path: filePath }: { readonly path: string }) => {
  const derived = describe(readFileSync(filePath, "utf-8"), "Introduction");
  return pageSchema.extend({
    description: z.string().default(derived.description),
    title: z.string().default(derived.title),
  });
};

const mdxOptions = applyMdxPreset({
  rehypeCodeOptions: { themes: shikiThemes },
  remarkPlugins: (plugins) => [remarkRepoMarkdown, ...plugins],
});

// fumadocs-mdx 16 enables processed markdown by default, which emits `fumadocs-core/server` imports inside the
// compiled repo markdown files outside `site/` (where `site/node_modules` is not in module resolution scope).
const postprocess = { includeProcessedMarkdown: false };

const guide = defineCollections({
  async: false,
  dir: "../docs",
  mdxOptions,
  postprocess,
  schema,
  type: "doc",
});

const repoPages = defineCollections({
  async: false,
  dir: "..",
  files: ["README.md", "packages/*/README.md", "crates/README.md"],
  mdxOptions,
  postprocess,
  schema,
  type: "doc",
});

// Package pages in the order a reader meets them: the model, the backend, the app, then tooling.
const packageOrder = [
  "core",
  "react",
  "rpc",
  "transport-memory",
  "transport-message-port",
  "transport-tauri",
  "transport-frames",
  "crates",
  "navigation",
  "deep-links",
  "scheduling",
  "devtools",
  "create-spice-app",
];

const meta = (
  folder: string,
  data: MetaData
): VirtualFile<{ pageData: never; metaData: MetaData }> => ({
  data,
  path: folder === "" ? "meta.json" : `${folder}/meta.json`,
  type: "meta",
});

/** `README.md` -> `index.md`, `packages/core/README.md` -> `packages/core.md`, `crates/README.md` -> `packages/crates.md`. */
const repoPagePath = (path: string) =>
  path === "README.md"
    ? "index.md"
    : `packages/${path.split("/").at(-2) ?? path}.md`;

const repoSource = update(repoPages.toFumadocsSource())
  .page((page) => ({ ...page, path: repoPagePath(page.path) }))
  .build();

export const source = loader({
  baseUrl: docsRoute,
  source: {
    guide: guide.toFumadocsSource(),
    repo: repoSource,
    // Order and section titles of the sidebar.
    tree: {
      files: [
        meta("", {
          pages: [
            "index",
            "---Guide---",
            "concepts",
            "react",
            "rpc",
            "navigation",
            "deep-links",
            "scheduling",
            "devtools",
            "testing",
            "---For coding agents---",
            "agents/building-an-app",
            "packages",
          ],
        }),
        meta("packages", { pages: packageOrder, title: "Packages" }),
      ],
    },
  },
});

/** The repository file a page comes from, for "Edit on GitHub". */
export const repoPathOf = (pagePath: string) => {
  if (pagePath === "index.md") {
    return "README.md";
  }
  const pkg = /^packages\/(?<name>.+)\.md$/u.exec(pagePath)?.groups?.name;
  if (pkg === "crates") {
    return "crates/README.md";
  }
  return pkg === undefined ? `docs/${pagePath}` : `packages/${pkg}/README.md`;
};

interface Place {
  /** The sidebar heading the page sits under. */
  readonly section: string;
  /** Its place in the sidebar's reading order, from 1. */
  readonly index: number;
}

const readingOrder = (): Map<string, Place> => {
  const pages: { url: string; section: string }[] = [];
  const walk = (nodes: readonly PageTree.Node[], heading: string) => {
    let section = heading;
    for (const node of nodes) {
      if (node.type === "separator") {
        section = typeof node.name === "string" ? node.name : section;
      } else if (node.type === "page") {
        pages.push({ section, url: node.url });
      } else {
        const name = typeof node.name === "string" ? node.name : section;
        walk(node.index ? [node.index, ...node.children] : node.children, name);
      }
    }
  };
  walk(source.getPageTree().children, "Spice");
  return new Map(
    pages.map((page, index) => [
      page.url,
      { index: index + 1, section: page.section },
    ])
  );
};

const places = readingOrder();

/** Where a page sits in the sidebar, for the line over its title. */
export const placeOf = (url: string): Place =>
  places.get(url) ?? { index: 0, section: "Spice" };

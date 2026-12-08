// The site reads the repository's Markdown as it is on GitHub: a `# Title`, a lead paragraph, repo-relative links.
// These helpers turn that into what Fumadocs wants (title and description, site links) at build time, so the
// files themselves stay plain GitHub Markdown.
import { statSync } from "node:fs";
import path from "node:path";

import type { Code, Link, Root, RootContent } from "mdast";

import { docsRoute, githubFileUrl } from "@/lib/shared";

const H1 = /^# (?<title>.+)$/mu;
const INLINE_LINK = /\[(?<text>[^\]]+)\]\([^)]+\)/gu;
const INLINE_MARKS = /[`*_]/gu;

const plain = (markdown: string) =>
  markdown
    .replaceAll(INLINE_LINK, "$<text>")
    .replaceAll(INLINE_MARKS, "")
    .trim();

const isProse = (block: string) => !/^(?:[-*|>#<]|```|\d+\.)/u.test(block);

/** Title from the file's first `# heading`, description from its first prose paragraph. */
export const describe = (source: string, fallbackTitle: string) => {
  const title = H1.exec(source)?.groups?.title;
  const blocks = source.split(/\n\s*\n/u).map((block) => block.trim());
  const lead = blocks.find((block) => block !== "" && isProse(block));
  return {
    description: lead === undefined ? "" : plain(lead.replaceAll("\n", " ")),
    title: title === undefined ? fallbackTitle : plain(title),
  };
};

/** The repository root: the site lives in `<repo>/site` and builds from there. */
export const repoRoot = path.resolve(process.cwd(), "..");

/** Site route of a repository Markdown file, or null when the site does not publish it. */
export const routeOf = (repoPath: string): string | null => {
  if (repoPath === "README.md") {
    return docsRoute;
  }
  const doc = /^docs\/(?<page>.+)\.md$/u.exec(repoPath)?.groups?.page;
  if (doc !== undefined) {
    return `${docsRoute}/${doc}`;
  }
  const pkg =
    /^(?:packages\/(?<pkg>[^/]+)|(?<crates>crates))(?:\/README\.md)?\/?$/u.exec(
      repoPath
    )?.groups;
  if (pkg !== undefined) {
    return `${docsRoute}/packages/${pkg.pkg ?? "crates"}`;
  }
  return null;
};

const EXTERNAL = /^(?:[a-z][a-z+.-]*:|\/\/|#)/iu;

const isRepoDirectory = (repoPath: string, target: string) => {
  if (target.endsWith("/")) {
    return true;
  }
  try {
    return statSync(path.join(repoRoot, repoPath)).isDirectory();
  } catch {
    return !path.posix.basename(repoPath).includes(".");
  }
};

/** Repo-relative links become site routes when the site has the page, and GitHub links otherwise. */
const rewriteLink = (link: Link, fileRepoPath: string) => {
  if (EXTERNAL.test(link.url)) {
    return;
  }
  const [target = "", hash] = link.url.split("#");
  const repoPath = path.posix.normalize(
    path.posix.join(path.posix.dirname(fileRepoPath), target)
  );
  const route = routeOf(repoPath);
  const anchor = hash === undefined ? "" : `#${hash}`;
  if (route !== null) {
    link.url = `${route}${anchor}`;
    return;
  }
  const cleanPath = repoPath.replace(/\/$/u, "");
  link.url = `${githubFileUrl(cleanPath, isRepoDirectory(cleanPath, target) ? "tree" : "blob")}${anchor}`;
};

const FILE_META = /(?:^|\s)file=(?<file>\S+)/u;

/** Docs mark walkthrough blocks `ts file=src/x.ts` (for the doc-sample check); show that path as the title. */
const titleCode = (code: Code) => {
  const file =
    code.meta === null || code.meta === undefined
      ? undefined
      : FILE_META.exec(code.meta)?.groups?.file;
  code.meta = file === undefined ? null : `title="${file}"`;
  // The block's first line repeats the path as a comment for GitHub readers; the title says it now.
  if (file !== undefined && code.value.startsWith(`// ${file}\n`)) {
    code.value = code.value.slice(`// ${file}\n`.length);
  }
};

/**
 * Remark plugin for repository Markdown: drops the `# Title` (the page header shows it) and the raw HTML
 * GitHub renders (the README's centered logo), titles `file=` code blocks, and rewrites links.
 */
export const remarkRepoMarkdown =
  () => (tree: Root, file: { path?: string }) => {
    const fileRepoPath = path
      .relative(repoRoot, file.path ?? "")
      .split(path.sep)
      .join("/");
    tree.children = tree.children.filter(
      (node, index) =>
        !(node.type === "heading" && node.depth === 1 && index <= 1) &&
        node.type !== "html"
    );
    const visit = (node: Root | RootContent) => {
      if (node.type === "link") {
        rewriteLink(node, fileRepoPath);
      }
      if (node.type === "code") {
        titleCode(node);
      }
      if ("children" in node) {
        for (const child of node.children) {
          visit(child);
        }
      }
    };
    visit(tree);
  };

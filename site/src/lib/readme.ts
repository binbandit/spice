// The landing page says what the repository README says: its pitch, its code sample, its reasons and its
// package table are read from README.md at build time, so the two never drift apart.
import { readFile } from "node:fs/promises";
import path from "node:path";

import { repoRoot } from "@/lib/markdown";

/** A run of README text: plain, `code` or **strong**. */
export interface Span {
  readonly kind: "text" | "code" | "strong";
  readonly text: string;
}

const SPAN = /`(?<code>[^`]+)`|\*\*(?<strong>[^*]+)\*\*/gu;

export const spansOf = (markdown: string): Span[] => {
  const spans: Span[] = [];
  let at = 0;
  for (const match of markdown.matchAll(SPAN)) {
    if (match.index > at) {
      spans.push({ kind: "text", text: markdown.slice(at, match.index) });
    }
    const { code, strong } = match.groups ?? {};
    spans.push(
      code === undefined
        ? { kind: "strong", text: strong ?? "" }
        : { kind: "code", text: code }
    );
    at = match.index + match[0].length;
  }
  if (at < markdown.length) {
    spans.push({ kind: "text", text: markdown.slice(at) });
  }
  return spans;
};

const sectionOf = (readme: string, heading: string) => {
  const start = readme.indexOf(`## ${heading}\n`);
  if (start === -1) {
    throw new Error(`README.md has no "## ${heading}" section`);
  }
  const body = readme.slice(start + heading.length + 4);
  const end = body.indexOf("\n## ");
  return end === -1 ? body : body.slice(0, end);
};

export interface Reason {
  readonly title: string;
  readonly body: Span[];
}

export interface PackageRow {
  /** Package names as the table lists them (`orni-edge`, `orni-edge-tauri` share a row). */
  readonly names: readonly string[];
  /** Repo folder: `packages/core`, `crates`. */
  readonly folder: string;
  readonly summary: Span[];
}

const REASON = /^- \*\*(?<title>[^*]+?)\.?\*\* (?<body>.+)$/u;
const PACKAGE_ROW =
  /^\| \[(?<names>[^\]]+)\]\((?<folder>[^)]+)\) \| (?<summary>.+) \|$/u;
const FENCE = /```tsx\n(?<code>[\s\S]+?)\n```/u;
const SHELL = /```sh\n(?<commands>[\s\S]+?)\n```/u;

/** The version the packages are released at, from `@orni/core`'s manifest (they move together). */
export const readVersion = async () => {
  const manifest: unknown = JSON.parse(
    await readFile(path.join(repoRoot, "packages/core/package.json"), "utf-8")
  );
  const version =
    typeof manifest === "object" && manifest !== null && "version" in manifest
      ? manifest.version
      : undefined;
  if (typeof version !== "string") {
    throw new TypeError("packages/core/package.json has no version");
  }
  return version;
};

export const readReadme = async () => {
  const readme = await readFile(path.join(repoRoot, "README.md"), "utf-8");
  const pitch = readme
    .split("\n\n")
    .find((block) => block.startsWith("Orni is "));
  const quickstart = sectionOf(readme, "60 seconds");
  const example = FENCE.exec(quickstart)?.groups?.code;
  const commands = SHELL.exec(quickstart)?.groups?.commands?.split("\n");
  // The sentences either side of the example: what it shows, and what the starter adds.
  const around = quickstart.split(FENCE).map((part) =>
    part
      .trim()
      .split("\n\n")
      .filter((block) => block !== "" && !block.startsWith("```"))
  );
  const exampleIntro = around[0]?.at(-1)?.replace(/:$/u, ".");
  const exampleOutro = around.at(-1)?.[0];
  if (
    pitch === undefined ||
    example === undefined ||
    commands === undefined ||
    exampleIntro === undefined ||
    exampleOutro === undefined
  ) {
    throw new Error(
      "README.md lost its pitch paragraph or its 60-second commands and example"
    );
  }
  const reasons = sectionOf(readme, "Why Orni")
    .split("\n")
    .flatMap((line): Reason[] => {
      const groups = REASON.exec(line)?.groups;
      return groups?.title === undefined
        ? []
        : [{ body: spansOf(groups.body ?? ""), title: groups.title }];
    });
  const packages = sectionOf(readme, "Packages")
    .split("\n")
    .flatMap((line): PackageRow[] => {
      const groups = PACKAGE_ROW.exec(line)?.groups;
      if (groups?.names === undefined || groups.folder === undefined) {
        return [];
      }
      return [
        {
          folder: groups.folder,
          names: groups.names
            .split(",")
            .map((name) => name.replaceAll("`", "").trim()),
          summary: spansOf(groups.summary ?? ""),
        },
      ];
    });
  return {
    commands,
    example,
    exampleIntro: spansOf(exampleIntro),
    exampleOutro: spansOf(exampleOutro.replaceAll("\n", " ")),
    packages,
    pitch: spansOf(pitch.replaceAll("\n", " ")),
    reasons,
  };
};

/** The screen folders from docs/navigation.md ("## Files"): the tree the Terrain stage draws as a map. */
export const readScreenTree = async () => {
  const navigation = await readFile(
    path.join(repoRoot, "docs/navigation.md"),
    "utf-8"
  );
  const tree = /## Files\n\n```\n(?<tree>[\s\S]+?)\n```/u.exec(navigation)
    ?.groups?.tree;
  if (tree === undefined) {
    throw new Error('docs/navigation.md lost the file tree under "## Files"');
  }
  return tree.split("\n");
};

/** A paragraph's spans split after its first sentence. */
export const splitFirstSentence = (spans: readonly Span[]) => {
  for (const [index, span] of spans.entries()) {
    const end = span.kind === "text" ? span.text.indexOf(". ") : -1;
    if (end !== -1) {
      return {
        first: [
          ...spans.slice(0, index),
          { ...span, text: span.text.slice(0, end + 1) },
        ],
        rest: [
          { ...span, text: span.text.slice(end + 2) },
          ...spans.slice(index + 1),
        ],
      };
    }
  }
  return { first: spans, rest: [] };
};

/** Greedy word wrap at spaces: lines of at most `width` characters, unless one word alone is longer. */
export const wrapWords = (text: string, width: number) => {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    if (current !== "" && current.length + 1 + word.length > width) {
      lines.push(current);
      current = word;
    } else {
      current = current === "" ? word : `${current} ${word}`;
    }
  }
  lines.push(current);
  return lines;
};

/** Whole-line `//` comments longer than `columns` rewrapped at the same indent, so a code card needn't scroll. */
export const wrapComments = (source: string, columns: number) =>
  source
    .split("\n")
    .flatMap((line) => {
      const groups = /^(?<indent>\s*)\/\/ (?<text>.+)$/u.exec(line)?.groups;
      if (line.length <= columns || groups === undefined) {
        return [line];
      }
      const prefix = `${groups.indent ?? ""}// `;
      return wrapWords(groups.text ?? "", columns - prefix.length).map(
        (part) => `${prefix}${part}`
      );
    })
    .join("\n");

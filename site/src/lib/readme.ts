// The landing page says what the repository says: its pitch, its quickstart commands and its reasons are read
// from README.md, and the screen folders from docs/navigation.md, at build time, so they never drift apart.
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

const REASON = /^- \*\*(?<title>[^*]+?)\.?\*\* (?<body>.+)$/u;
const SHELL = /```sh\n(?<commands>[\s\S]+?)\n```/u;

export const readReadme = async () => {
  const readme = await readFile(path.join(repoRoot, "README.md"), "utf-8");
  const pitch = readme
    .split("\n\n")
    .find((block) => block.startsWith("Spice is "));
  const commands = SHELL.exec(
    sectionOf(readme, "60 seconds")
  )?.groups?.commands?.split("\n");
  if (pitch === undefined || commands === undefined) {
    throw new Error(
      "README.md lost its pitch paragraph or its 60-second commands"
    );
  }
  const reasons = sectionOf(readme, "Why Spice")
    .split("\n")
    .flatMap((line): Reason[] => {
      const groups = REASON.exec(line)?.groups;
      return groups?.title === undefined
        ? []
        : [{ body: spansOf(groups.body ?? ""), title: groups.title }];
    });
  /** The reason whose title starts with `title`. */
  const reason = (title: string) => {
    const found = reasons.find((entry) => entry.title.startsWith(title));
    if (found === undefined) {
      throw new Error(`README.md's "Why Spice" lost "${title}"`);
    }
    return found.body;
  };
  return { commands, pitch: spansOf(pitch.replaceAll("\n", " ")), reason };
};

/** The screen folders from docs/navigation.md ("## Files"), one line each. */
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

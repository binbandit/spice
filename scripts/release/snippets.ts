// Type-checks every TypeScript code block in the public docs (README, docs/, the skill) against the published
// packages, inside a generated starter app so `@/...` imports resolve to the starter's real files. Each block is
// its own module and its own program: blocks may register their own app ports. Info string markers:
//   ```ts file=src/edges/tags.ts   the block is that whole file: written into the app (restored after its
//                                  markdown file), so later blocks of a walkthrough can import it
//   ```ts fragment                 cannot stand alone (a few lines of a larger file); listed, not checked
/* oxlint-disable no-await-in-loop -- documents share the one app, so they go in order */
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { $ } from "bun";

import { root } from "./workspace";

interface Snippet {
  readonly source: string;
  readonly line: number;
  readonly language: "ts" | "tsx";
  readonly code: string;
  /** Where the block lives in the app, for `file=` blocks. */
  readonly file: string | null;
}

const FENCE = /^(?<indent>[ \t]*)```(?<info>[^\n]*)$/u;
const LANGUAGE = /^(?<language>tsx?)(?<rest>\s.*)?$/u;
const FILE_MARKER = /\bfile=(?<file>\S+)/u;

const markdownFiles = async () => {
  const docs = await readdir(path.join(root, "docs"), { recursive: true });
  return [
    "README.md",
    "skills/spice/SKILL.md",
    ...docs
      .filter((file) => file.endsWith(".md"))
      .map((file) => path.join("docs", file)),
  ];
};

/** The ts/tsx blocks of one file, indentation removed (blocks inside list items are indented). */
const snippetsOf = (source: string, text: string) => {
  const snippets: Snippet[] = [];
  const fragments: string[] = [];
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const open = FENCE.exec(lines[index] ?? "");
    if (open?.groups === undefined) {
      continue;
    }
    const { indent = "", info = "" } = open.groups;
    const close = lines.findIndex(
      (line, at) => at > index && line.trim() === "```"
    );
    const body = lines
      .slice(index + 1, close)
      .map((line) => line.slice(indent.length));
    const language = LANGUAGE.exec(info.trim())?.groups;
    if (language?.language === "ts" || language?.language === "tsx") {
      const isFragment = language.rest?.includes("fragment") === true;
      if (isFragment) {
        fragments.push(`${source}:${index + 1}`);
      } else {
        const file =
          FILE_MARKER.exec(language.rest ?? "")?.groups?.file ?? null;
        snippets.push({
          code: body.join("\n"),
          file,
          language: language.language,
          line: index + 1,
          source,
        });
      }
    }
    index = close;
  }
  return { fragments, snippets };
};

/** Writes a markdown file's `file=` blocks into the app; returns how to put the app back. */
const placeFiles = async (appDir: string, snippets: readonly Snippet[]) => {
  const originals = new Map<string, string | null>();
  for (const { code, file } of snippets) {
    if (file === null) {
      continue;
    }
    const target = path.join(appDir, file);
    const existing = Bun.file(target);
    if (!originals.has(target)) {
      originals.set(
        target,
        (await existing.exists()) ? await existing.text() : null
      );
    }
    await Bun.write(target, `${code}\n`);
  }
  return async () => {
    for (const [target, original] of originals) {
      await (original === null ? rm(target) : Bun.write(target, original));
    }
  };
};

const checkOne = async (
  appDir: string,
  dir: string,
  snippet: Snippet,
  index: number
) => {
  const name = `snippet-${index}`;
  const file = path.join(dir, `${name}.${snippet.language}`);
  // A module of its own, so top-level names never collide.
  await writeFile(
    file,
    snippet.file === null
      ? `${snippet.code}\nexport {};\n`
      : `import "@/${snippet.file.replace(/^src\//u, "").replace(/\.tsx?$/u, "")}";\n`
  );
  const config = path.join(dir, `${name}.json`);
  await writeFile(
    config,
    JSON.stringify({
      compilerOptions: { noUnusedLocals: false },
      extends: "../tsconfig.json",
      // The starter's ports.ts registers the app's ports, unless the block registers its own.
      files: [
        `${name}.${snippet.language}`,
        "../src/env.d.ts",
        ...(snippet.code.includes('declare module "@usespice/core"')
          ? []
          : ["../src/app/ports.ts"]),
      ],
      include: [],
    })
  );
  const result = await $`bunx tsc --noEmit -p ${config}`
    .cwd(appDir)
    .quiet()
    .nothrow();
  if (result.exitCode === 0) {
    return null;
  }
  const errors = result.stdout
    .toString()
    .split("\n")
    .filter((line) => line.includes("error"))
    .map((line) =>
      line.replace(`doc-snippets/${name}.${snippet.language}`, "line")
    );
  return `${snippet.source}:${snippet.line}\n    ${errors.join("\n    ")}`;
};

/** Checks every snippet inside `appDir` (an installed starter); returns the failures. */
export const checkSnippets = async (appDir: string) => {
  const dir = path.join(appDir, "doc-snippets");
  await mkdir(dir, { recursive: true });
  const fragments: string[] = [];
  const failures: string[] = [];
  let checked = 0;
  for (const markdown of await markdownFiles()) {
    const found = snippetsOf(
      markdown,
      await Bun.file(path.join(root, markdown)).text()
    );
    fragments.push(...found.fragments);
    const restore = await placeFiles(appDir, found.snippets);
    // A document's blocks only read the app, so they check in parallel.
    const first = checked;
    const results = await Promise.all(
      found.snippets.map((snippet, index) =>
        checkOne(appDir, dir, snippet, first + index)
      )
    );
    checked += found.snippets.length;
    failures.push(...results.filter((failure) => failure !== null));
    await restore();
  }
  return { checked, failures, fragments };
};

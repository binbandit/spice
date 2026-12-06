// Proves the starter works as a user gets it: create-spice-app, unpacked from the tarball that gets published,
// generates an app against the packed packages (`--local`), which then installs, type-checks, lints, passes its
// tests and builds for production.
// Then, inside that app, every code sample of the public docs type-checks (snippets.ts).
// Run after `bun run build && bun run release:verify`: `bun run release:starter`. Exits 1 on the first failure.
/* oxlint-disable no-await-in-loop, no-console */
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { $ } from "bun";

import { checkSnippets } from "./snippets";
import { releaseDir, root, tarballOf } from "./workspace";
import type { Manifest } from "./workspace";

// Outside the repository: inside it, the repository's .gitignore (which ignores .release/) hides the app's
// files from its own linter.
const starterDir = path.join(
  await mkdtemp(path.join(tmpdir(), "spice-starter-")),
  "starter"
);
// The tarball, not the staged folder: packing can leave files out, and users only get what was packed.
const creator: Manifest = await Bun.file(
  path.join(releaseDir, "packages", "create-spice-app", "package.json")
).json();
const unpacked = path.join(path.dirname(starterDir), "create-spice-app");
await mkdir(unpacked);
await $`tar -xzf ${tarballOf(creator)} -C ${unpacked}`.quiet();
const cli = path.join(unpacked, "package", "dist", "cli.js");

// Packages the docs use that the starter does not depend on.
const docsOnly = ["deep-links", "transport-tauri"].map((name) => {
  const [tarball] = [
    ...new Bun.Glob(`usespice-${name}-*.tgz`).scanSync(
      path.join(releaseDir, "tarballs")
    ),
  ];
  if (tarball === undefined) {
    throw new Error(`no @usespice/${name} tarball: run bun run release:verify`);
  }
  return `@usespice/${name}@${path.join(releaseDir, "tarballs", tarball)}`;
});

const fail = (message: string) => {
  console.error(`FAILED (kept in ${starterDir}) ${message}`);
  process.exit(1);
};

const steps: readonly (readonly [string, readonly string[], string])[] = [
  ["generate", ["bun", cli, starterDir, "--local", root], releaseDir],
  ["install", ["bun", "install"], starterDir],
  ["check", ["bun", "run", "check"], starterDir],
  ["build", ["bun", "run", "build"], starterDir],
  ["docs packages", ["bun", "add", "--dev", ...docsOnly], starterDir],
];
for (const [step, command, cwd] of steps) {
  const result = await $`${command}`.cwd(cwd).quiet().nothrow();
  if (result.exitCode !== 0) {
    fail(
      `${step}: ${command.join(" ")}\n${result.stdout.toString()}${result.stderr.toString()}`
    );
  }
  console.log(`ok     starter ${step}`);
}

const snippets = await checkSnippets(starterDir);
if (snippets.failures.length > 0) {
  fail(`doc snippets:\n${snippets.failures.join("\n")}`);
}
console.log(
  `ok     doc snippets: ${snippets.checked} type-check, ${snippets.fragments.length} fragments skipped`
);
await rm(path.dirname(starterDir), { force: true, recursive: true });

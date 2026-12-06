// Builds every workspace package into `.release/packages/<folder>`, ready to pack: ESM plus bundled
// declarations from tsdown, with the package's `@/` aliases resolved and every package import left external,
// next to the package.json, README and data directories it publishes. Every package is built at the version in
// its package.json, or at `RELEASE_VERSION` when that is set (the release workflow sets it from its tag).
// Run: `bun run build`.
/* oxlint-disable no-await-in-loop, no-console */
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { build } from "tsdown";

import {
  copiedDirs,
  entriesOf,
  findWorkspaces,
  publishManifest,
  releaseDir,
  root,
  versionsOf,
} from "./workspace";

// Anything that is not a relative path, an absolute path or the package's own `@/` alias is someone else's
// module: npm packages, `node:` builtins, `bun`. A library ships imports of them, never copies.
const isExternal = (id: string) =>
  !(
    id.startsWith(".") ||
    id.startsWith("@/") ||
    path.isAbsolute(id) ||
    id.startsWith("\0")
  );

const LOCAL_ONLY = new Set(["node_modules", "dist", "bun.lock", ".DS_Store"]);

const copyIfPresent = async (from: string, to: string) => {
  if (await Bun.file(from).exists()) {
    await cp(from, to);
  }
};

const workspaces = await findWorkspaces();
const versions = versionsOf(workspaces, process.env.RELEASE_VERSION);
await rm(path.join(releaseDir, "packages"), { force: true, recursive: true });

const buildOne = async (workspace: (typeof workspaces)[number]) => {
  const { dir, manifest, stagedDir } = workspace;
  const entries = entriesOf(manifest);
  for (const entry of entries) {
    if (!(await Bun.file(path.join(dir, entry.source)).exists())) {
      throw new Error(`${entry.source} does not exist`);
    }
  }
  await build({
    config: false,
    cwd: dir,
    deps: { dts: { neverBundle: isExternal }, neverBundle: isExternal },
    dts: true,
    // Absolute paths: the declaration bundler names entries by resolved id, and relative ids lose their folders.
    entry: Object.fromEntries(
      entries.map((entry) => [entry.name, path.join(dir, entry.source)])
    ),
    format: "esm",
    logLevel: "warn",
    outDir: path.join(stagedDir, "dist"),
    platform: "neutral",
    tsconfig: path.join(dir, "tsconfig.json"),
  });

  await mkdir(stagedDir, { recursive: true });
  await writeFile(
    path.join(stagedDir, "package.json"),
    `${JSON.stringify(publishManifest(manifest, versions), null, 2)}\n`
  );
  await copyIfPresent(
    path.join(dir, "README.md"),
    path.join(stagedDir, "README.md")
  );
  // A package's own license wins; otherwise the repository's.
  const license = (await Bun.file(path.join(dir, "LICENSE")).exists())
    ? path.join(dir, "LICENSE")
    : path.join(root, "LICENSE");
  await copyIfPresent(license, path.join(stagedDir, "LICENSE"));
  for (const data of copiedDirs(manifest)) {
    await cp(path.join(dir, data), path.join(stagedDir, data), {
      recursive: true,
    });
  }
  // Never ship what installing or building a bundled folder in place leaves behind.
  for (const [published, from] of Object.entries(manifest.bundledDirs ?? {})) {
    await cp(path.join(dir, from), path.join(stagedDir, published), {
      filter: (source) => !LOCAL_ONLY.has(path.basename(source)),
      recursive: true,
    });
  }
  return entries.map((entry) => entry.name);
};

// Every package is attempted, so one broken package does not hide the state of the others.
const failures: string[] = [];
for (const workspace of workspaces) {
  const { folder, manifest } = workspace;
  try {
    const built = await buildOne(workspace);
    console.log(
      `built  ${manifest.name}@${versions.get(manifest.name)} (${folder}): ${built.join(", ")}`
    );
  } catch (error) {
    const reason =
      error instanceof Error ? error.message.split("\n")[0] : String(error);
    failures.push(`${manifest.name} (${folder}): ${reason}`);
    console.error(`FAILED ${manifest.name} (${folder}): ${reason}`);
  }
}
if (failures.length > 0) {
  console.error(
    `\n${failures.length} of ${workspaces.length} packages did not build:\n  ${failures.join("\n  ")}`
  );
  process.exit(1);
}

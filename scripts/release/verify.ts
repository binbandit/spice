// Proves every built package works as published. For each package in `.release/packages`: publint and
// arethetypeswrong (ESM-only), no imports of undeclared packages and no references to TypeScript sources in
// its output, then `bun pm pack`. Then a consumer installs the tarballs, type-checks an import of every
// entry against them (`nodenext` and `bundler`, declarations checked too), and imports every entry at
// runtime. Run after `bun run build`: `bun run release:verify`. Exits 1 on any problem.
/* oxlint-disable no-await-in-loop, no-console */
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  checkPackage,
  createPackageFromTarballData,
} from "@arethetypeswrong/core";
import { $ } from "bun";
import { publint } from "publint";
import { formatMessage } from "publint/utils";

import { findWorkspaces, releaseDir, root, tarballOf } from "./workspace";
import type { Manifest } from "./workspace";

const tarballDir = path.join(releaseDir, "tarballs");
const consumerDir = path.join(releaseDir, "consumer");
const tsc = path.join(root, "node_modules", ".bin", "tsc");

// Every package is ESM-only, so arethetypeswrong's CommonJS resolutions do not apply.
const IGNORED_RESOLUTIONS = new Set(["node10", "node16-cjs"]);
const IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](?<specifier>[^"']+)["']/gu;
// A relative path to a `.ts` file points into the package's own sources, which are not published. Bare names
// such as "entrypoint.ts" are conventions for the user's files and stay allowed.
const TYPESCRIPT_PATH = /["'`]\.{1,2}\/[^"'`\s]*\.tsx?["'`]/gu;
// Every file in a tarball sits under `package/`.
const TARBALL_ROOT = /^package\//u;

interface Packed {
  readonly manifest: Manifest;
  readonly tarball: string;
}

const problems = new Map<string, string[]>();
const report = (name: string, problem: string) => {
  problems.set(name, [...(problems.get(name) ?? []), problem]);
};

const filesUnder = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
};

const packageNameOf = (specifier: string) => {
  const parts = specifier.split("/");
  return specifier.startsWith("@")
    ? parts.slice(0, 2).join("/")
    : (parts[0] ?? specifier);
};

const isBuiltin = (specifier: string) =>
  specifier.startsWith("node:") ||
  specifier === "bun" ||
  specifier.startsWith("bun:");

/** Imports of packages the manifest does not declare, and relative paths to `.ts` files (not shipped). */
const checkOutput = async (stagedDir: string, manifest: Manifest) => {
  const declared = new Set([
    manifest.name,
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ]);
  for (const file of await filesUnder(path.join(stagedDir, "dist"))) {
    const text = await Bun.file(file).text();
    const relative = path.relative(stagedDir, file);
    for (const match of text.matchAll(IMPORT)) {
      const specifier = match.groups?.specifier ?? "";
      const bare = !(specifier.startsWith(".") || specifier.startsWith("/"));
      if (
        bare &&
        !isBuiltin(specifier) &&
        !declared.has(packageNameOf(specifier))
      ) {
        report(
          manifest.name,
          `${relative} imports "${specifier}", which package.json does not declare`
        );
      }
    }
    if (file.endsWith(".js")) {
      for (const [reference] of text.matchAll(TYPESCRIPT_PATH)) {
        report(
          manifest.name,
          `${relative} refers to ${reference}, a TypeScript file that is not published`
        );
      }
    }
  }
};

const runPublint = async (stagedDir: string, manifest: Manifest) => {
  const { messages, pkg } = await publint({
    level: "warning",
    pkgDir: stagedDir,
    strict: true,
  });
  for (const message of messages) {
    report(
      manifest.name,
      `publint ${message.type}: ${formatMessage(message, pkg) ?? message.code}`
    );
  }
};

const runAttw = async (tarball: string, manifest: Manifest) => {
  // A command-line package (no exports) has no types to check.
  if (manifest.exports === undefined) {
    return;
  }
  const data = new Uint8Array(await Bun.file(tarball).arrayBuffer());
  const result = await checkPackage(createPackageFromTarballData(data));
  if (!result.types) {
    report(manifest.name, "arethetypeswrong: the package ships no types");
    return;
  }
  for (const problem of result.problems) {
    const resolution =
      "resolutionKind" in problem ? problem.resolutionKind : undefined;
    if (resolution !== undefined && IGNORED_RESOLUTIONS.has(resolution)) {
      continue;
    }
    const where = "entrypoint" in problem ? ` at ${problem.entrypoint}` : "";
    report(
      manifest.name,
      `arethetypeswrong: ${problem.kind}${where}${resolution ? ` (${resolution})` : ""}`
    );
  }
};

const pack = async (stagedDir: string, manifest: Manifest): Promise<string> => {
  const tarball = tarballOf(manifest);
  await $`bun pm pack --filename ${tarball} --quiet`.cwd(stagedDir).quiet();
  // The packer leaves some files out without saying so (Bun drops bunfig.toml, npm drops .gitignore).
  const listing = await $`tar -tzf ${tarball}`.text();
  const packed = new Set(
    listing.split("\n").map((entry) => entry.replace(TARBALL_ROOT, ""))
  );
  for (const file of await filesUnder(stagedDir)) {
    const relative = path.relative(stagedDir, file);
    if (!packed.has(relative)) {
      report(manifest.name, `${relative} is staged but packing left it out`);
    }
  }
  return tarball;
};

/** Import specifiers for every published entry (wildcard data exports excluded). */
const entrySpecifiers = (manifest: Manifest) =>
  Object.keys(manifest.exports ?? {})
    .filter((key) => !key.includes("*"))
    .map((key) =>
      key === "." ? manifest.name : `${manifest.name}${key.slice(1)}`
    );

const writeConsumer = async (packed: readonly Packed[]) => {
  const rootManifest = (await Bun.file(
    path.join(root, "package.json")
  ).json()) as Manifest;
  const rootRanges = {
    ...rootManifest.dependencies,
    ...rootManifest.devDependencies,
  };
  const tarballs = Object.fromEntries(
    packed.map(({ manifest, tarball }) => [manifest.name, `file:${tarball}`])
  );
  // Peers as a consumer would install them, with their DefinitelyTyped packages when the repo uses those.
  const peers: Record<string, string> = {
    "@types/node": rootRanges["@types/node"] ?? "*",
  };
  for (const { manifest } of packed) {
    for (const [peer, range] of Object.entries(
      manifest.peerDependencies ?? {}
    )) {
      peers[peer] ??= range;
      const types = `@types/${peer.replace("@", "").replace("/", "__")}`;
      if (rootRanges[types] !== undefined) {
        peers[types] ??= rootRanges[types];
      }
    }
  }
  await rm(consumerDir, { force: true, recursive: true });
  await mkdir(consumerDir, { recursive: true });
  const manifest = {
    dependencies: { ...peers, ...tarballs },
    name: "release-consumer",
    // Inter-package dependencies resolve to the tarballs too, not to a registry.
    overrides: tarballs,
    private: true,
    type: "module",
  };
  await writeFile(
    path.join(consumerDir, "package.json"),
    JSON.stringify(manifest, null, 2)
  );

  const specifiers = packed.flatMap(({ manifest: published }) =>
    entrySpecifiers(published)
  );
  const imports = specifiers.map(
    (specifier, index) => `import * as entry${index} from "${specifier}";`
  );
  await writeFile(
    path.join(consumerDir, "consumer.ts"),
    `${imports.join("\n")}\n\nexport const entries = [${specifiers.map((_, index) => `entry${index}`).join(", ")}] as const;\n`
  );
  const compilerOptions = {
    lib: ["ES2023", "DOM", "DOM.Iterable"],
    noEmit: true,
    skipLibCheck: false,
    strict: true,
    target: "ES2023",
    types: ["node"],
  };
  for (const [mode, options] of [
    ["nodenext", { module: "nodenext", moduleResolution: "nodenext" }],
    ["bundler", { module: "preserve", moduleResolution: "bundler" }],
  ] as const) {
    await writeFile(
      path.join(consumerDir, `tsconfig.${mode}.json`),
      JSON.stringify(
        {
          compilerOptions: { ...compilerOptions, ...options },
          files: ["consumer.ts"],
        },
        null,
        2
      )
    );
  }
  return specifiers;
};

const ownerOf = (specifier: string, packed: readonly Packed[]) =>
  packed.find(
    ({ manifest }) =>
      specifier === manifest.name || specifier.startsWith(`${manifest.name}/`)
  )?.manifest.name ?? specifier;

const checkConsumer = async (packed: readonly Packed[]) => {
  const specifiers = await writeConsumer(packed);
  const install = await $`bun install`.cwd(consumerDir).quiet().nothrow();
  if (install.exitCode !== 0) {
    report("consumer", `bun install failed:\n${install.stderr.toString()}`);
    return;
  }
  for (const mode of ["nodenext", "bundler"]) {
    const check = await $`${tsc} -p ${`tsconfig.${mode}.json`}`
      .cwd(consumerDir)
      .quiet()
      .nothrow();
    for (const line of check.stdout
      .toString()
      .split("\n")
      .filter((text) => text.includes("error"))) {
      const owner = packed.find(({ manifest }) =>
        line.includes(`node_modules/${manifest.name}/`)
      );
      report(
        owner?.manifest.name ?? "consumer",
        `tsc (${mode}): ${line.trim()}`
      );
    }
  }
  // Node first; an entry that needs Bun's runtime (it imports `bun`) is then tried under Bun and noted.
  for (const specifier of specifiers) {
    const script = `await import(${JSON.stringify(specifier)})`;
    const node = await $`node --input-type=module -e ${script}`
      .cwd(consumerDir)
      .quiet()
      .nothrow();
    if (node.exitCode === 0) {
      continue;
    }
    const needsBun = node.stderr.toString().includes("'bun'");
    const bun = needsBun
      ? await $`bun -e ${script}`.cwd(consumerDir).quiet().nothrow()
      : null;
    if (bun?.exitCode === 0) {
      console.log(`note   ${specifier} needs the Bun runtime`);
      continue;
    }
    const output = (bun ?? node).stderr
      .toString()
      .trim()
      .split("\n")
      .slice(0, 3)
      .join(" | ");
    report(
      ownerOf(specifier, packed),
      `importing ${specifier} failed: ${output}`
    );
  }
};

const workspaces = await findWorkspaces();
await rm(tarballDir, { force: true, recursive: true });
await mkdir(tarballDir, { recursive: true });
const packed: Packed[] = [];
for (const { folder, stagedDir } of workspaces) {
  const file = Bun.file(path.join(stagedDir, "package.json"));
  if (!(await file.exists())) {
    report(folder, "not built (run `bun run build` and fix its errors first)");
    continue;
  }
  const manifest = (await file.json()) as Manifest;
  await checkOutput(stagedDir, manifest);
  await runPublint(stagedDir, manifest);
  const tarball = await pack(stagedDir, manifest);
  await runAttw(tarball, manifest);
  packed.push({ manifest, tarball });
}
await checkConsumer(packed);

for (const { manifest } of packed) {
  const found = problems.get(manifest.name) ?? [];
  console.log(`${found.length === 0 ? "ok    " : "FAILED"} ${manifest.name}`);
  for (const problem of found) {
    console.log(`       - ${problem}`);
  }
}
for (const [name, found] of problems) {
  if (!packed.some(({ manifest }) => manifest.name === name)) {
    console.log(`FAILED ${name}`);
    for (const problem of found) {
      console.log(`       - ${problem}`);
    }
  }
}
if (problems.size > 0) {
  process.exit(1);
}
console.log(`\nall ${packed.length} packages verified`);

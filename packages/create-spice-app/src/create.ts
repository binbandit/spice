// Copies the starter into a new directory and points its @usespice/* dependencies at real versions.
import {
  cp,
  mkdir,
  readdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import { CONFIG_FILE, PACKAGE_SCOPE } from "@/brand";

/** Where @usespice/* dependencies come from: a published version range, or the packed release of a checkout. */
export type SpiceSource =
  | { readonly kind: "version"; readonly range: string }
  | { readonly kind: "local"; readonly releaseDir: string };

export interface CreateOptions {
  readonly template: string;
  readonly target: string;
  readonly source: SpiceSource;
}

type Dependencies = Readonly<Record<string, string>>;

interface Manifest {
  readonly name?: string;
  readonly version?: string;
  readonly dependencies?: Dependencies;
  readonly devDependencies?: Dependencies;
  readonly [field: string]: unknown;
}

// Never copied from the template folder (it may have been installed and built in place).
const SKIPPED = new Set(["node_modules", "dist", "bun.lock", ".DS_Store"]);
// Packing leaves some files out of a published package (npm drops .gitignore, Bun drops bunfig.toml), so the
// template ships them under these names and createApp renames them.
const SHIPPED_AS = {
  _gitignore: ".gitignore",
  "_bunfig.toml": "bunfig.toml",
} as const;

const NAME_UNSAFE = /[^a-z0-9._-]+/gu;
const NAME_EDGES = /^[._-]+|-+$/gu;
const MAX_NAME_LENGTH = 214;

const packageNameOf = (directory: string) =>
  path
    .basename(directory)
    .toLowerCase()
    .replaceAll(NAME_UNSAFE, "-")
    .replaceAll(NAME_EDGES, "")
    .slice(0, MAX_NAME_LENGTH) || "spice-app";

const isMissing = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

const isEmptyOrMissing = async (directory: string) => {
  try {
    const entries = await readdir(directory);
    return entries.length === 0;
  } catch (error) {
    if (isMissing(error)) {
      return true;
    }
    throw error;
  }
};

const readManifest = async (file: string): Promise<Manifest> =>
  JSON.parse(await readFile(file, "utf-8"));

/**
 * `file:` specifiers for the tarball of every @usespice package in a checkout's `.release` (`bun run build` then
 * `bun run release:verify` pack them). Tarballs, not folders: a package manager copies a folder dependency into
 * each dependent, and two copies of @usespice/core do not recognize each other's stores.
 */
const localPackages = async (releaseDir: string): Promise<Dependencies> => {
  const packagesDir = path.join(releaseDir, "packages");
  const folders = await readdir(packagesDir);
  const entries = await Promise.all(
    folders.map(async (folder) => {
      const { name, version } = await readManifest(
        path.join(packagesDir, folder, "package.json")
      );
      if (
        name?.startsWith(PACKAGE_SCOPE) !== true ||
        typeof version !== "string"
      ) {
        return [];
      }
      // The file name `bun pm pack` gives: "@usespice/core" 1.2.0 -> usespice-core-1.2.0.tgz.
      const tarball = path.join(
        releaseDir,
        "tarballs",
        `${name.slice(1).replace("/", "-")}-${version}.tgz`
      );
      return [[name, `file:${tarball}`] as const];
    })
  );
  // Sorted, as formatters keep package.json maps.
  return Object.fromEntries(
    entries.flat().toSorted(([a], [b]) => a.localeCompare(b))
  );
};

const pin = (
  deps: Dependencies | undefined,
  specifierOf: (name: string) => string
) =>
  deps === undefined
    ? undefined
    : Object.fromEntries(
        Object.entries(deps).map(([name, specifier]) => [
          name,
          name.startsWith(PACKAGE_SCOPE) ? specifierOf(name) : specifier,
        ])
      );

export const createApp = async ({
  template,
  target,
  source,
}: CreateOptions) => {
  if (!(await isEmptyOrMissing(target))) {
    throw new Error(`${target} is not empty`);
  }
  // Read before copying, so a bad --local leaves nothing behind.
  const local =
    source.kind === "local" ? await localPackages(source.releaseDir) : {};
  const specifierOf = (name: string) => {
    if (source.kind === "version") {
      return source.range;
    }
    const specifier = local[name];
    if (specifier === undefined) {
      throw new Error(`${name} is not built in ${source.releaseDir}`);
    }
    return specifier;
  };

  await mkdir(target, { recursive: true });
  await cp(template, target, {
    filter: (from) => !SKIPPED.has(path.basename(from)),
    recursive: true,
  });
  await Promise.all(
    Object.entries(SHIPPED_AS).map(([shipped, name]) =>
      rename(path.join(target, shipped), path.join(target, name))
    )
  );

  const manifestPath = path.join(target, "package.json");
  const manifest = await readManifest(manifestPath);
  const name = packageNameOf(target);
  const dependencies = pin(manifest.dependencies, specifierOf);
  const devDependencies = pin(manifest.devDependencies, specifierOf);
  const next = {
    ...manifest,
    name,
    ...(dependencies === undefined ? {} : { dependencies }),
    ...(devDependencies === undefined ? {} : { devDependencies }),
    // Local builds depend on each other by version; overrides point those at the builds too.
    ...(source.kind === "local" ? { overrides: local } : {}),
  };
  await writeFile(manifestPath, `${JSON.stringify(next, null, 2)}\n`);
  // The app id stamps builds (the telemetry service name); it starts as the package name.
  await writeFile(
    path.join(target, CONFIG_FILE),
    `export default { app: { id: ${JSON.stringify(name)} } };\n`
  );
  return { name };
};

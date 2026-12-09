// What each workspace package builds and publishes, derived from its package.json by a few conventions, so
// the build and the verification agree without per-package config. Read by `build.ts` and `verify.ts`.
import { readdir } from "node:fs/promises";
import path from "node:path";

export const root = path.resolve(import.meta.dirname, "../..");
/** Built packages, tarballs and the consumer check live here (gitignored). */
export const releaseDir = path.join(root, ".release");

type Dependencies = Readonly<Record<string, string>>;
type ExportTarget = string | Readonly<Record<string, string>>;

/** The package.json fields the release reads. Every other field is published as written. */
export interface Manifest {
  readonly name: string;
  readonly version: string;
  readonly private?: boolean;
  readonly exports?: Readonly<Record<string, ExportTarget>>;
  readonly bin?: string | Readonly<Record<string, string>>;
  readonly dependencies?: Dependencies;
  readonly peerDependencies?: Dependencies;
  readonly optionalDependencies?: Dependencies;
  readonly devDependencies?: Dependencies;
  readonly scripts?: Dependencies;
  readonly files?: readonly string[];
  /** Folders from elsewhere in the repo to ship inside the package: `{ "<published folder>": "<path from the package>" }`. */
  readonly bundledDirs?: Readonly<Record<string, string>>;
  readonly sideEffects?: boolean | readonly string[];
  readonly publishConfig?: Readonly<Record<string, unknown>> & {
    readonly exports?: Readonly<Record<string, ExportTarget>>;
    readonly bin?: Readonly<Record<string, string>>;
  };
  readonly [field: string]: unknown;
}

export interface Workspace {
  /** The package directory's name under `packages/`. */
  readonly folder: string;
  readonly dir: string;
  readonly manifest: Manifest;
  /** Where the built package is assembled and packed from. */
  readonly stagedDir: string;
}

/** One built module: `source` (relative to the package) becomes `dist/<name>.js` and `dist/<name>.d.ts`. */
export interface Entry {
  readonly name: string;
  readonly source: string;
}

const SOURCE_TARGET = /^\.\/src\/(?<name>.+)\.tsx?$/u;
const SEMVER = /^\d+\.\d+\.\d+(?:-[\da-z-]+(?:\.[\da-z-]+)*)?$/iu;
// Convention: `src/testing/**` holds test helpers (they import `bun:test`); they stay in the repo only.
const DEV_ONLY = /^\.\/src\/testing\//u;

const readManifest = async (dir: string): Promise<Manifest | null> => {
  const file = Bun.file(path.join(dir, "package.json"));
  if (!(await file.exists())) {
    return null;
  }
  const manifest: Manifest = await file.json();
  return manifest;
};

/** Every `packages/*` package with `exports` or a `bin`: the ones a release builds. */
export const findWorkspaces = async (): Promise<Workspace[]> => {
  const packagesDir = path.join(root, "packages");
  const listed = await readdir(packagesDir, { withFileTypes: true });
  const folders = listed
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted();
  const workspaces: Workspace[] = [];
  for (const folder of folders) {
    const dir = path.join(packagesDir, folder);
    // oxlint-disable-next-line no-await-in-loop
    const manifest = await readManifest(dir);
    if (manifest?.exports !== undefined || manifest?.bin !== undefined) {
      workspaces.push({
        dir,
        folder,
        manifest,
        stagedDir: path.join(releaseDir, "packages", folder),
      });
    }
  }
  return workspaces;
};

const sourceName = (target: ExportTarget): string | null => {
  if (typeof target !== "string" || DEV_ONLY.test(target)) {
    return null;
  }
  return SOURCE_TARGET.exec(target)?.groups?.name ?? null;
};

const binTargets = (manifest: Manifest): Readonly<Record<string, string>> => {
  if (manifest.bin === undefined) {
    return {};
  }
  return typeof manifest.bin === "string"
    ? { [manifest.name.split("/").at(-1) ?? manifest.name]: manifest.bin }
    : manifest.bin;
};

/** The modules to build: every published TypeScript export target and every TypeScript `bin`. */
export const entriesOf = (manifest: Manifest): Entry[] => {
  const targets = [
    ...Object.values(manifest.exports ?? {}),
    ...Object.values(binTargets(manifest)),
  ];
  const entries = new Map<string, Entry>();
  for (const target of targets) {
    const name = sourceName(target);
    if (name !== null && typeof target === "string") {
      entries.set(name, { name, source: target.slice(2) });
    }
  }
  return [...entries.values()];
};

const distTarget = (name: string) => ({
  types: `./dist/${name}.d.ts`,
  default: `./dist/${name}.js`,
});

/**
 * The published `exports`: `publishConfig.exports` when the package states it, else each TypeScript target
 * mapped to its built files, other targets (data such as JSON fixtures) kept, and `src/testing` left out.
 */
export const publishedExports = (
  manifest: Manifest
): Readonly<Record<string, ExportTarget>> => {
  if (manifest.publishConfig?.exports !== undefined) {
    return manifest.publishConfig.exports;
  }
  const exports: Record<string, ExportTarget> = {};
  for (const [key, target] of Object.entries(manifest.exports ?? {})) {
    if (typeof target === "string" && DEV_ONLY.test(target)) {
      continue;
    }
    const name = sourceName(target);
    exports[key] = name === null ? target : distTarget(name);
  }
  return exports;
};

/** Directories a non-TypeScript export target lives in (`./fixtures/*` -> `fixtures`): shipped as they are. */
export const copiedDirs = (manifest: Manifest): string[] => {
  const dirs = new Set<string>();
  for (const target of Object.values(publishedExports(manifest))) {
    if (typeof target === "string" && !target.startsWith("./dist/")) {
      const [first] = target.slice(2).split("/");
      if (first !== undefined && first !== "" && first !== "*") {
        dirs.add(first);
      }
    }
  }
  return [...dirs];
};

const resolveWorkspaceRanges = (
  dependencies: Dependencies | undefined,
  versions: ReadonlyMap<string, string>
): Dependencies | undefined => {
  if (dependencies === undefined) {
    return undefined;
  }
  return Object.fromEntries(
    Object.entries(dependencies).map(([name, range]) => {
      if (!range.startsWith("workspace:")) {
        return [name, range];
      }
      const version = versions.get(name);
      if (version === undefined) {
        throw new Error(
          `${name} is a workspace dependency, but no workspace package has that name`
        );
      }
      const prefix = range.slice("workspace:".length);
      return [
        name,
        prefix === "^" || prefix === "~" ? `${prefix}${version}` : version,
      ];
    })
  );
};

/**
 * The package.json a release publishes: the source manifest without `private`, `scripts` and `devDependencies`,
 * at its release version, with `publishConfig.exports`/`bin` applied (or derived), exports pointing at `dist`,
 * `workspace:` ranges resolved to the sibling package's version, and `files` covering what is shipped. Source
 * manifests stay `private`, so only this one can reach npm.
 */
export const publishManifest = (
  manifest: Manifest,
  versions: ReadonlyMap<string, string>
): Record<string, unknown> => {
  const {
    bundledDirs: _bundled,
    devDependencies: _dev,
    private: _private,
    publishConfig = {},
    scripts: _scripts,
    ...kept
  } = manifest;
  // `exports` and `bin` are applied here; the rest (`access`, `registry`, `tag`) is read by npm at publish time.
  const { exports: _exports, bin: _bin, ...npmPublishConfig } = publishConfig;
  const bin = Object.fromEntries(
    Object.entries(publishConfig.bin ?? binTargets(manifest)).map(
      ([command, target]) => {
        const name = sourceName(target);
        return [command, name === null ? target : `./dist/${name}.js`];
      }
    )
  );
  return {
    ...kept,
    version: versions.get(manifest.name) ?? manifest.version,
    ...(Object.keys(npmPublishConfig).length > 0
      ? { publishConfig: npmPublishConfig }
      : {}),
    ...(Object.keys(bin).length > 0 ? { bin } : {}),
    dependencies: resolveWorkspaceRanges(manifest.dependencies, versions),
    // A command-line package publishes no `exports`.
    ...(manifest.exports === undefined
      ? {}
      : { exports: publishedExports(manifest) }),
    files: manifest.files ?? [
      "dist",
      ...copiedDirs(manifest),
      ...Object.keys(manifest.bundledDirs ?? {}),
    ],
    optionalDependencies: resolveWorkspaceRanges(
      manifest.optionalDependencies,
      versions
    ),
    peerDependencies: resolveWorkspaceRanges(
      manifest.peerDependencies,
      versions
    ),
  };
};

/**
 * Each package's published version. Packages release in lockstep: a `release` version (the release workflow
 * passes its tag's) applies to every one; without it each keeps the version in its package.json.
 */
export const versionsOf = (
  workspaces: readonly Workspace[],
  release?: string
): ReadonlyMap<string, string> => {
  if (release !== undefined && !SEMVER.test(release)) {
    throw new Error(`"${release}" is not a version (1.2.3 or 1.2.3-beta.1)`);
  }
  return new Map(
    workspaces.map(({ manifest }) => [
      manifest.name,
      release ?? manifest.version,
    ])
  );
};

/** Where `release:verify` packs a built package, and where `release:publish` publishes it from. */
export const tarballOf = ({ name, version }: Manifest) =>
  path.join(
    releaseDir,
    "tarballs",
    `${name.replace("@", "").replace("/", "-")}-${version}.tgz`
  );

import { BRAND } from "@/brand";

/** The module an app imports its catalog records from. */
export const CATALOG_MODULE = `virtual:${BRAND}/catalog`;
const RESOLVED = `\0${CATALOG_MODULE}`;

// Declarations and the files every open needs load with the bundle; views and layouts are split per entrypoint.
const EAGER_FILES = ["entrypoint.ts", "card.ts", "loading.tsx", "error.tsx"];
const LAZY_FILES = ["view.tsx", "layout.tsx"];

export interface DunePluginOptions {
  /** The folder discovery searches, from the Vite root (default `/src`). */
  readonly root?: string;
}

/** The part of Vite's plugin interface this plugin uses; Vite takes it as is, so the package needs no Vite. */
export interface DunePlugin {
  readonly name: string;
  readonly enforce: "pre";
  readonly resolveId: (id: string) => string | null;
  readonly load: (id: string) => string | null;
}

const globsOf = (root: string, files: readonly string[]): string =>
  JSON.stringify(files.map((file) => `${root}/**/${file}`));

/** The source of the catalog module: both `import.meta.glob` maps as the records `buildCatalogFromModules` takes. */
export const catalogModuleSource = (root: string): string =>
  [
    `const eager = import.meta.glob(${globsOf(root, EAGER_FILES)}, { eager: true });`,
    `const lazy = import.meta.glob(${globsOf(root, LAZY_FILES)});`,
    "export const modules = [...Object.entries(eager), ...Object.entries(lazy)].map(([path, module]) => ({ path, module }));",
    "",
  ].join("\n");

const trimmed = (root: string): string => {
  const withSlash = root.startsWith("/") ? root : `/${root}`;
  return withSlash.endsWith("/") ? withSlash.slice(0, -1) : withSlash;
};

/**
 * Catalog discovery for Vite: `import { modules } from "virtual:<brand>/catalog"` gives the module records of
 * every entrypoint and transcript card under `root`, ready for `createDuneApp(modules, ...)`.
 */
export const dune = (options: DunePluginOptions = {}): DunePlugin => {
  const root = trimmed(options.root ?? "/src");
  return {
    enforce: "pre",
    load: (id) => (id === RESOLVED ? catalogModuleSource(root) : null),
    name: BRAND,
    resolveId: (id) => (id === CATALOG_MODULE ? RESOLVED : null),
  };
};

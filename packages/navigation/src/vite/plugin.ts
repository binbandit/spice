import path from "node:path";

import { BRAND } from "@/brand";
import { spiceDefines } from "@/build/config";
import { emitPreloadGroups } from "@/vite/preload";
import type { PreloadGroups } from "@/vite/preload";

export type { PreloadGroups } from "@/vite/preload";

/** The module an app imports its catalog records from. */
export const CATALOG_MODULE = `virtual:${BRAND}/catalog`;
const RESOLVED = `\0${CATALOG_MODULE}`;

// Declarations and the files every open needs load with the bundle; views and layouts are split per entrypoint.
const EAGER_FILES = ["entrypoint.ts", "card.ts", "loading.tsx", "error.tsx"];
const LAZY_FILES = ["view.tsx", "layout.tsx"];

export interface SpicePluginOptions {
  /** The folder discovery searches, from the Vite root (default `/src`). */
  readonly root?: string;
  /** The folder holding the app config (default the Vite root). */
  readonly configDir?: string;
  /** Emit static JS and CSS dependencies by group, given chunk names or entry module paths. */
  readonly preloadGroups?: PreloadGroups;
}

/** The part of Vite's plugin interface this plugin uses; Vite takes it as is, so the package needs no Vite. */
export interface SpicePlugin {
  readonly name: string;
  readonly enforce: "pre";
  readonly generateBundle?: ReturnType<typeof emitPreloadGroups>;
  /** Stamps the app's identity from its config into `define`. */
  readonly config: (config: {
    readonly root?: string;
  }) => Promise<{ readonly define: Readonly<Record<string, string>> }>;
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
 * Catalog discovery for Vite: the `modules` export of the `CATALOG_MODULE` module holds the records of every
 * entrypoint and transcript card under `root`, ready for `createSpiceApp(modules, ...)`. It also stamps the app's
 * id and telemetry flag from the app config, like `spiceDefines` does for other bundlers.
 */
export const spice = (options: SpicePluginOptions = {}): SpicePlugin => {
  const root = trimmed(options.root ?? "/src");
  return {
    config: async (config) => ({
      define: await spiceDefines(
        path.resolve(options.configDir ?? config.root ?? process.cwd())
      ),
    }),
    enforce: "pre",
    ...(options.preloadGroups === undefined
      ? {}
      : { generateBundle: emitPreloadGroups(options.preloadGroups) }),
    load: (id) => (id === RESOLVED ? catalogModuleSource(root) : null),
    name: BRAND,
    resolveId: (id) => (id === CATALOG_MODULE ? RESOLVED : null),
  };
};

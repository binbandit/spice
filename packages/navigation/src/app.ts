import type { Clock, StoreRegistry } from "@dune/core";

import { buildCatalogFromModules } from "@/catalog/catalog";
import type { Catalog } from "@/catalog/catalog";
import type { CatalogModule } from "@/catalog/modules";
import type { Surfaces } from "@/catalog/surfaces";
import type { LinkPolicy } from "@/react/link-policy";
import { createNavigationRuntime } from "@/runtime/runtime";
import type { NavigationRuntime, RuntimeOptions } from "@/runtime/runtime";

export interface DuneAppOptions<Facts, Deps> {
  readonly surfaces?: Surfaces;
  readonly links?: LinkPolicy;
  readonly navigation: RuntimeOptions<Facts, Deps>;
  readonly stores?: StoreRegistry;
  readonly clock?: Clock;
  readonly transcriptCardSchema?: ReadonlyMap<string, ReadonlySet<string>>;
}

export interface DuneApp {
  readonly catalog: Catalog;
  readonly runtime: NavigationRuntime;
  readonly stores?: StoreRegistry;
  readonly links?: LinkPolicy;
}

/**
 * An app from its module records (`import.meta.glob` maps, or the `dune()` Vite plugin's): the catalog, the
 * navigation runtime over it, and what `<Dune.Root>` provides (stores, link policy).
 */
export const createDuneApp = <Facts, Deps>(
  modules: readonly CatalogModule[],
  options: DuneAppOptions<Facts, Deps>
): DuneApp => {
  const catalog = buildCatalogFromModules(modules, {
    ...(options.surfaces === undefined ? {} : { surfaces: options.surfaces }),
    ...(options.transcriptCardSchema === undefined
      ? {}
      : { transcriptCardSchema: options.transcriptCardSchema }),
  });
  const openExternal =
    options.navigation.openExternal ?? options.links?.openExternal;
  const runtime = createNavigationRuntime(
    catalog,
    {
      ...options.navigation,
      ...(openExternal === undefined ? {} : { openExternal }),
    },
    options.clock === undefined ? {} : { clock: options.clock }
  );
  return {
    catalog,
    runtime,
    ...(options.stores === undefined ? {} : { stores: options.stores }),
    ...(options.links === undefined ? {} : { links: options.links }),
  };
};

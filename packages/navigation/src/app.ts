import type { Clock, StoreRegistry } from "@orni/core";

import { buildCatalogFromModules } from "@/catalog/catalog";
import type { Catalog } from "@/catalog/catalog";
import type { CatalogModule } from "@/catalog/modules";
import type { DefaultSurfaces, Surfaces } from "@/catalog/surfaces";
import type { LinkPolicy } from "@/react/link-policy";
import { createNavigationRuntime } from "@/runtime/runtime";
import type { NavigationRuntime, RuntimeOptions } from "@/runtime/runtime";

export interface OrniAppOptions<Facts, Deps, S extends Surfaces = Surfaces> {
  readonly surfaces?: S;
  readonly links?: LinkPolicy;
  readonly navigation: RuntimeOptions<Facts, Deps>;
  readonly stores?: StoreRegistry;
  readonly clock?: Clock;
  readonly transcriptCardSchema?: ReadonlyMap<string, ReadonlySet<string>>;
}

/** An app over slots `S`; register it (`interface Register { app: typeof app }`) to type the React hooks. */
export interface OrniApp<S extends Surfaces = Surfaces> {
  readonly catalog: Catalog<S>;
  readonly runtime: NavigationRuntime<S>;
  readonly stores?: StoreRegistry;
  readonly links?: LinkPolicy;
}

/**
 * An app from its module records (`import.meta.glob` maps, or the `orni()` Vite plugin's): the catalog, the
 * navigation runtime over it, and what `<Orni.Root>` provides (stores, link policy).
 */
export function createOrniApp<
  Facts,
  Deps,
  const S extends Surfaces = DefaultSurfaces,
>(
  modules: readonly CatalogModule[],
  options: OrniAppOptions<Facts, Deps, S>
): OrniApp<S>;
export function createOrniApp<Facts, Deps>(
  modules: readonly CatalogModule[],
  options: OrniAppOptions<Facts, Deps>
): OrniApp {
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
}

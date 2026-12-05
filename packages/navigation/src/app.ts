import type { Clock, StoreRegistry } from "@usespice/core";

import { RENDER_TRACE_SESSION } from "@/brand";
import { buildCatalogFromModules } from "@/catalog/catalog";
import type { Catalog } from "@/catalog/catalog";
import type { CatalogModule } from "@/catalog/modules";
import type { DefaultSurfaces, Surfaces } from "@/catalog/surfaces";
import type { LinkPolicy } from "@/react/link-policy";
import { internalsOf } from "@/runtime/internals";
import { createNavigationRuntime } from "@/runtime/runtime";
import type { NavigationRuntime, RuntimeOptions } from "@/runtime/runtime";
import type { RenderBudgets, RenderSink } from "@/tracing/types";

export interface SpiceAppOptions<Facts, Deps, S extends Surfaces = Surfaces> {
  readonly surfaces?: S;
  readonly links?: LinkPolicy;
  readonly navigation: RuntimeOptions<Facts, Deps>;
  readonly stores?: StoreRegistry;
  readonly clock?: Clock;
  readonly transcriptCardSchema?: ReadonlyMap<string, ReadonlySet<string>>;
  /**
   * Where views report renders, loading waits and the first presentation (`otlpSink`, `portSink` from
   * `@usespice/navigation/tracing`). Without it, a render trace session on `globalThis` gets its own sink.
   */
  readonly tracing?: RenderSink;
  /** Milliseconds per budget id (`<slot>:<feature>[/<segments>]`, `home`); events past theirs say `overBudget`. */
  readonly budgets?: RenderBudgets;
}

/** An app over slots `S`; register it (`interface Register { app: typeof app }`) to type the React hooks. */
export interface SpiceApp<S extends Surfaces = Surfaces> {
  readonly catalog: Catalog<S>;
  readonly runtime: NavigationRuntime<S>;
  readonly stores?: StoreRegistry;
  readonly links?: LinkPolicy;
  /** The sink views report to: the `tracing` option, a session's (null when sampled out), or null. */
  readonly tracing: Promise<RenderSink | null>;
}

/** A host's render trace session record, when one is set; its sink module loads only then. */
const traceSession = (): { readonly record: unknown } | null => {
  const descriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    RENDER_TRACE_SESSION
  );
  return descriptor === undefined ? null : { record: descriptor.value };
};

const sessionTracingOf = (
  runtime: NavigationRuntime
): Promise<RenderSink | null> => {
  const session = traceSession();
  if (session === null) {
    return Promise.resolve(null);
  }
  const loading = import("@/tracing/session").then(({ sessionTracing }) =>
    sessionTracing(session.record)
  );
  void internalsOf(runtime).renders.addLater(loading);
  return loading;
};

/**
 * An app from its module records (`import.meta.glob` maps, or the `spice()` Vite plugin's): the catalog, the
 * navigation runtime over it, and what `<Spice.Root>` provides (stores, link policy).
 */
export function createSpiceApp<
  Facts,
  Deps,
  const S extends Surfaces = DefaultSurfaces,
>(
  modules: readonly CatalogModule[],
  options: SpiceAppOptions<Facts, Deps, S>
): SpiceApp<S>;
export function createSpiceApp<Facts, Deps>(
  modules: readonly CatalogModule[],
  options: SpiceAppOptions<Facts, Deps>
): SpiceApp {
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
    {
      ...(options.clock === undefined ? {} : { clock: options.clock }),
      ...(options.tracing === undefined ? {} : { tracing: options.tracing }),
      ...(options.budgets === undefined ? {} : { budgets: options.budgets }),
    }
  );
  return {
    catalog,
    runtime,
    tracing:
      options.tracing === undefined
        ? sessionTracingOf(runtime)
        : Promise.resolve(options.tracing),
    ...(options.stores === undefined ? {} : { stores: options.stores }),
    ...(options.links === undefined ? {} : { links: options.links }),
  };
}

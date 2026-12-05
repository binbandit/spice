import type {
  CatalogModule,
  EntrypointError,
  NavigationEvent,
  RuntimeOptions,
  Surfaces,
} from "@/impl/navigation-types";
import { catalogOf } from "@/support/catalog";
import { impl } from "@/support/harness";
import { navigation } from "@/support/navigation";

export type Facts = Readonly<Record<string, unknown>>;

/** A navigation runtime over the given entrypoints, recording entrypoint errors and store events. */
export const runtimeOf = (
  entries: readonly { readonly modules: readonly CatalogModule[] }[],
  options: {
    readonly surfaces?: Surfaces;
    readonly facts?: Facts;
    readonly runtime?: Partial<RuntimeOptions<Facts, unknown>>;
  } = {}
) => {
  const catalog = catalogOf(entries, options.surfaces);
  const errors: EntrypointError[] = [];
  const facts = impl.core.createStore<Facts>(options.facts ?? {}, {
    name: "facts",
  });
  const runtime = navigation.createNavigationRuntime<Facts, unknown>(catalog, {
    facts,
    onEntrypointError: (error) => errors.push(error),
    ...options.runtime,
  });
  const events: NavigationEvent[] = [];
  runtime.store.subscribe((event) => events.push(event));
  const state = () => runtime.store.getCanonicalSnapshot();
  return {
    actions: runtime.actions,
    catalog,
    errors,
    events,
    facts,
    runtime,
    state,
  };
};

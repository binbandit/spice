import type { StoreRegistry } from "@orni/core";

/** What entrypoint loaders, preloads and resolvers receive as `deps`. */
export interface AppDeps {
  readonly stores: StoreRegistry;
}

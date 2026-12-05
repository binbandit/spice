import type { StoreRegistry } from "@usespice/core";

/** What entrypoint loaders, preloads and resolvers receive as `deps`. */
export interface AppDeps {
  readonly stores: StoreRegistry;
}

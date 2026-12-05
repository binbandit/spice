import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { ComponentType } from "react";

import type {
  CatalogModule,
  EntrypointDeclaration,
  EntrypointOptions,
  Surfaces,
} from "@/impl/navigation-types";
import { navigation } from "@/support/navigation";

const { buildCatalogFromModules, defineEntrypoint } = navigation;

const EmptyView = () => null;

/**
 * A params schema as a plain object. Spice accepts only object-valued Standard Schemas for entrypoint params, so a
 * callable schema (arktype's) is passed through its `~standard` property.
 */
export const paramsSchema = <T>(
  schema: StandardSchemaV1<unknown, T>
): StandardSchemaV1<unknown, T> => ({
  "~standard": schema["~standard"],
});

/**
 * The module records `import.meta.glob` would give for one entrypoint folder: an eager `entrypoint.ts`, a lazy
 * `view.tsx` (and `layout.tsx` when given), and eager `loading.tsx` / `error.tsx` when given.
 */
export const entrypointModules = (
  folder: string,
  declaration: EntrypointDeclaration<never, unknown>,
  components: {
    readonly view?: ComponentType<never>;
    readonly layout?: ComponentType<never>;
    readonly loading?: ComponentType;
    readonly error?: ComponentType<never>;
    /** Loads `view.tsx` instead of resolving `view` at once, to hold or fail the chunk load. */
    readonly loadView?: () => Promise<unknown>;
  } = {}
): CatalogModule[] => {
  const modules: CatalogModule[] = [
    { module: { default: declaration }, path: `${folder}/entrypoint.ts` },
    {
      module:
        components.loadView ??
        (() => Promise.resolve({ default: components.view ?? EmptyView })),
      path: `${folder}/view.tsx`,
    },
  ];
  if (components.layout !== undefined) {
    const { layout } = components;
    modules.push({
      module: () => Promise.resolve({ default: layout }),
      path: `${folder}/layout.tsx`,
    });
  }
  if (components.loading !== undefined) {
    modules.push({
      module: { default: components.loading },
      path: `${folder}/loading.tsx`,
    });
  }
  if (components.error !== undefined) {
    modules.push({
      module: { default: components.error },
      path: `${folder}/error.tsx`,
    });
  }
  return modules;
};

/** Declares an entrypoint and returns it with its module records. */
export const entrypoint = <P = undefined, Value = undefined, Facts = unknown>(
  folder: string,
  options: EntrypointOptions<P, Value, unknown, Facts> = {},
  components?: Parameters<typeof entrypointModules>[2]
) => {
  const declaration = defineEntrypoint<P, Value, unknown, Facts>(options);
  return {
    declaration,
    modules: entrypointModules(folder, declaration as never, components),
  };
};

/** Builds a catalog from entrypoints made by `entrypoint`. */
export const catalogOf = (
  entries: readonly { readonly modules: readonly CatalogModule[] }[],
  surfaces?: Surfaces
) =>
  buildCatalogFromModules(
    entries.flatMap((entry) => entry.modules),
    surfaces === undefined ? {} : { surfaces }
  );

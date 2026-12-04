import type { ComponentType } from "react";

import { siblingPath } from "@/catalog/paths";
import type {
  ErrorViewProps,
  LayoutProps,
  TranscriptCardProps,
  ViewProps,
} from "@/react/props";
import { Tracked } from "@/tracked";

/** A record like the ones `import.meta.glob` produces: eager modules are objects, lazy ones loader functions. */
export interface CatalogModule {
  readonly path: string;
  readonly module: unknown;
}

/** What each sibling file's default export takes: the file name is the contract. */
export interface SiblingProps {
  readonly "view.tsx": ViewProps<unknown, unknown>;
  readonly "layout.tsx": LayoutProps;
  readonly "loading.tsx": Readonly<Record<string, never>>;
  readonly "error.tsx": ErrorViewProps;
}
export type SiblingFile = keyof SiblingProps;

/** A code-split sibling: its component loads once, and a failed load stays failed until `retry`. */
export interface LazyModule<Props> {
  readonly kind: "lazy";
  readonly path: string;
  /** The same thenable until the load fails and `retry` forgets it, so React's `use` can read it every render. */
  readonly load: () => Tracked<ComponentType<Props>>;
  readonly retry: () => void;
}

export class ChunkExportError extends TypeError {
  override readonly name = "ChunkExportError";

  constructor(path: string) {
    super(`${path} must default-export a component function`);
  }
}

export interface EagerModule<Props> {
  readonly kind: "eager";
  readonly path: string;
  readonly Component: ComponentType<Props>;
}

/** The default export of a module record, when it has one. */
export const defaultExport = (
  module: unknown
):
  | { readonly found: true; readonly value: unknown }
  | { readonly found: false } =>
  ((typeof module === "object" && module !== null) ||
    typeof module === "function") &&
  "default" in module
    ? { found: true, value: module.default }
    : { found: false };

/**
 * Module records are untyped by nature: a function default export is taken as the component its file name says
 * it is (see `SiblingProps`). This is the one place untyped modules acquire props.
 */
export const isComponent = <Props>(
  value: unknown
): value is ComponentType<Props> => typeof value === "function";

/** Loads a module into `chunk`: its default export must be the component; any failure fails the chunk. */
const loadInto = async <Props>(
  chunk: Tracked<ComponentType<Props>>,
  path: string,
  load: () => unknown
): Promise<void> => {
  try {
    const exported = defaultExport(await load());
    if (exported.found && isComponent<Props>(exported.value)) {
      chunk.fulfil(exported.value);
    } else {
      chunk.fail(new ChunkExportError(path));
    }
  } catch (error) {
    chunk.fail(error);
  }
};

const lazyModule = <Props>(
  path: string,
  load: () => unknown
): LazyModule<Props> => {
  let chunk: Tracked<ComponentType<Props>> | null = null;
  return {
    kind: "lazy",
    load: () => {
      if (chunk !== null) {
        return chunk;
      }
      const loading = new Tracked<ComponentType<Props>>();
      chunk = loading;
      void loadInto(loading, path, load);
      return loading;
    },
    path,
    retry: () => {
      if (chunk?.status === "rejected") {
        chunk = null;
      }
    },
  };
};

const lazyRecord = <Props>(
  record: CatalogModule | undefined,
  problems: string[]
): LazyModule<Props> | null => {
  if (record === undefined) {
    return null;
  }
  const { module } = record;
  if (typeof module !== "function") {
    problems.push(
      `${record.path} lazy module must be a loader function returning a promise of the module`
    );
    return null;
  }
  return lazyModule(record.path, () => module());
};

export const lazySibling = <File extends SiblingFile>(
  declarationPath: string,
  file: File,
  modules: ReadonlyMap<string, CatalogModule>,
  problems: string[]
): LazyModule<SiblingProps[File]> | null =>
  lazyRecord(modules.get(siblingPath(declarationPath, file)), problems);

/** A transcript card's `view.tsx`: a component of the entry it renders. */
export const cardView = (
  declarationPath: string,
  modules: ReadonlyMap<string, CatalogModule>,
  problems: string[]
): LazyModule<TranscriptCardProps> | null =>
  lazyRecord(modules.get(siblingPath(declarationPath, "view.tsx")), problems);

export const eagerSibling = <File extends SiblingFile>(
  declarationPath: string,
  file: File,
  modules: ReadonlyMap<string, CatalogModule>,
  problems: string[]
): EagerModule<SiblingProps[File]> | null => {
  const record = modules.get(siblingPath(declarationPath, file));
  if (record === undefined) {
    return null;
  }
  const exported = defaultExport(record.module);
  if (!(exported.found && isComponent<SiblingProps[File]>(exported.value))) {
    problems.push(`${record.path} must default-export a component function`);
    return null;
  }
  return { Component: exported.value, kind: "eager", path: record.path };
};

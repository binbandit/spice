import type { StandardSchemaV1 } from "@standard-schema/spec";

import type {
  Catalog,
  CatalogEntry,
  TranscriptCardEntry,
} from "@/catalog/catalog";
import type { EagerModule, LazyModule, SiblingProps } from "@/catalog/modules";
import type { ResolvedRouteConfig } from "@/entrypoints/tileset-config";
import type {
  EntrypointDeclaration,
  EntrypointShape,
} from "@/entrypoints/types";
import type { TranscriptCardProps } from "@/react/props";

/** What the runtime knows about an entry beyond its public description: its declaration and modules. */
export interface EntryRecord extends CatalogEntry {
  readonly handle: EntrypointDeclaration<unknown, unknown>;
  readonly shape: EntrypointShape;
  readonly params?: StandardSchemaV1;
  readonly tilesetRoute?: ResolvedRouteConfig;
  readonly view: LazyModule<SiblingProps["view.tsx"]>;
  readonly layout?: LazyModule<SiblingProps["layout.tsx"]>;
  readonly loading?: EagerModule<SiblingProps["loading.tsx"]>;
  readonly errorView?: EagerModule<SiblingProps["error.tsx"]>;
}

export interface CardRecord extends TranscriptCardEntry {
  readonly view: LazyModule<TranscriptCardProps>;
}

// Public entries are plain frozen descriptions; what only the runtime and React need hangs off them here.
const entries = new WeakMap<CatalogEntry, EntryRecord>();
const cards = new WeakMap<TranscriptCardEntry, CardRecord>();

export class ForeignCatalogError extends TypeError {
  override readonly name = "ForeignCatalogError";

  constructor() {
    super("This catalog entry was not made by buildCatalogFromModules");
  }
}

export const registerEntry = (
  entry: CatalogEntry,
  record: EntryRecord
): void => {
  entries.set(entry, record);
};

export const registerCard = (
  card: TranscriptCardEntry,
  record: CardRecord
): void => {
  cards.set(card, record);
};

export const recordOf = (entry: CatalogEntry): EntryRecord => {
  const record = entries.get(entry);
  if (record === undefined) {
    throw new ForeignCatalogError();
  }
  return record;
};

/** The record of entrypoint `id`, or null when the catalog has none. */
export const recordById = (
  catalog: Catalog,
  id: string
): EntryRecord | null => {
  const entry = Object.hasOwn(catalog.entrypointsById, id)
    ? catalog.entrypointsById[id]
    : undefined;
  return entry === undefined ? null : recordOf(entry);
};

export const cardRecordOf = (card: TranscriptCardEntry): CardRecord => {
  const record = cards.get(card);
  if (record === undefined) {
    throw new ForeignCatalogError();
  }
  return record;
};

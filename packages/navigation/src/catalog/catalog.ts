import type { StandardSchemaV1 } from "@standard-schema/spec";

import { entrypointProblems } from "@/catalog/checks";
import {
  cardView,
  defaultExport,
  eagerSibling,
  lazySibling,
} from "@/catalog/modules";
import type {
  CatalogModule,
  EagerModule,
  LazyModule,
  SiblingProps,
} from "@/catalog/modules";
import { nearMissProblem, slotTrees } from "@/catalog/near-miss";
import {
  compareText,
  labelOf,
  locateEntrypoint,
  normalizePath,
  siblingPath,
  SLUG,
} from "@/catalog/paths";
import type { EntrypointLocation } from "@/catalog/paths";
import { registerCard, registerEntry } from "@/catalog/records";
import { defaultSurfaces } from "@/catalog/surfaces";
import type { DefaultSurfaces, Surfaces } from "@/catalog/surfaces";
import { buildTree } from "@/catalog/tree";
import { CatalogValidationError } from "@/catalog/validation-error";
import {
  bindDeclaration,
  bindingOf,
  entrypointShape,
} from "@/entrypoints/declaration";
import { tilesetRoleOf } from "@/entrypoints/tileset-config";
import { isTranscriptCard } from "@/entrypoints/transcript-card";
import type { TranscriptCardDeclaration } from "@/entrypoints/transcript-card";
import type {
  EntrypointDeclaration,
  TilesetRouteConfig,
} from "@/entrypoints/types";
import type { TranscriptCardProps } from "@/react/props";

/** An entrypoint as the catalog describes it; its declaration and modules stay with the runtime. */
export interface CatalogEntry {
  readonly kind: "entrypoint";
  readonly id: string;
  readonly feature: string;
  readonly label: string;
  /** Entrypoint ids from the outermost ancestor down to this entry, inclusive. */
  readonly path: readonly string[];
  readonly surface: string;
  readonly index?: true;
  /** `<surface>:<feature>[/<segments>]`, stable across declared ids (render budgets key on it). */
  readonly budgetId: string;
  readonly sourcePath: string;
  readonly tileset?: boolean | "route";
  readonly viewBoundary?: string;
}

export interface TranscriptCardEntry {
  readonly kind: "transcript-card";
  readonly feature: string;
  readonly entryKind: string;
  readonly entryType: string;
  /** `<entryKind>:<entryType>`: what a transcript row dispatches on. */
  readonly protocolKey: string;
  readonly icon?: unknown;
  readonly placeholderHeight: number;
  readonly frame: "timeline" | "message";
  readonly sourcePath: string;
}

/** The discovered entrypoints and cards over the app's slots (`S`, as `declareSurfaces` declared them). */
export interface Catalog<S extends Surfaces = Surfaces> {
  readonly entrypoints: readonly CatalogEntry[];
  readonly entrypointsById: Readonly<Record<string, CatalogEntry>>;
  readonly transcriptCards: readonly TranscriptCardEntry[];
  readonly transcriptCardsByProtocolKey: Readonly<
    Record<string, TranscriptCardEntry>
  >;
  readonly surfaces: S;
}

export interface CatalogOptions<S extends Surfaces = Surfaces> {
  readonly surfaces?: S;
  /** Known transcript entry kinds and their types; cards claiming others are reported. */
  readonly transcriptCardSchema?: ReadonlyMap<string, ReadonlySet<string>>;
}

const CARD_PATH =
  /(?:^|\/)(?<feature>[^/]+)\/cards\/(?<entryKind>[^/]+)\/(?<entryType>[^/]+)\/card\.ts$/u;

interface CardLocation {
  readonly feature: string;
  readonly entryKind: string;
  readonly entryType: string;
  readonly sourcePath: string;
}

interface Found<Declaration, Location, ViewProps> {
  readonly location: Location;
  readonly declaration: Declaration;
  readonly view: LazyModule<ViewProps>;
  readonly layout: LazyModule<SiblingProps["layout.tsx"]> | null;
  readonly loading: EagerModule<SiblingProps["loading.tsx"]> | null;
  readonly errorView: EagerModule<SiblingProps["error.tsx"]> | null;
}

interface Kind<Declaration, Location, ViewProps> {
  readonly factory: string;
  /** The declaration's `view.tsx`, typed by what the kind renders. */
  readonly view: (
    declarationPath: string,
    modules: ReadonlyMap<string, CatalogModule>,
    problems: string[]
  ) => LazyModule<ViewProps> | null;
  readonly locate: (path: string, problems: string[]) => Location | null;
  readonly isDeclaration: (value: unknown) => value is Declaration;
  readonly check: (
    declaration: Declaration,
    location: Location
  ) => readonly string[];
  /** Entrypoints may have `layout.tsx`, `loading.tsx` and `error.tsx` beside `view.tsx`; cards only a view. */
  readonly layered: boolean;
}

const isDeclared = (
  value: unknown
): value is EntrypointDeclaration<unknown, unknown> =>
  entrypointShape(value) !== null;

const entrypointKind = (
  surfaces: Surfaces
): Kind<
  EntrypointDeclaration<unknown, unknown>,
  EntrypointLocation,
  SiblingProps["view.tsx"]
> => ({
  check: (declaration, location) =>
    entrypointProblems(entrypointShape(declaration) ?? {}, location),
  factory: "defineEntrypoint",
  isDeclaration: isDeclared,
  layered: true,
  view: (path, modules, problems) =>
    lazySibling(path, "view.tsx", modules, problems),
  locate: (path) => locateEntrypoint(path, surfaces),
});

const cardKind: Kind<
  TranscriptCardDeclaration,
  CardLocation,
  TranscriptCardProps
> = {
  check: (card, location) => {
    const problems: string[] = [];
    if (
      typeof card.placeholderHeight !== "number" ||
      !Number.isFinite(card.placeholderHeight) ||
      card.placeholderHeight <= 0
    ) {
      problems.push(
        `${location.sourcePath} must declare placeholderHeight as a finite positive number`
      );
    }
    if (
      card.frame !== undefined &&
      card.frame !== "timeline" &&
      card.frame !== "message"
    ) {
      problems.push(
        `${location.sourcePath} declares unsupported frame "${String(card.frame)}"; expected "timeline" or "message"`
      );
    }
    return problems;
  },
  factory: "defineTranscriptCard",
  isDeclaration: isTranscriptCard,
  layered: false,
  view: cardView,
  locate: (path, problems) => {
    const { entryKind, entryType, feature } =
      CARD_PATH.exec(path)?.groups ?? {};
    if (
      feature === undefined ||
      entryKind === undefined ||
      entryType === undefined
    ) {
      return null;
    }
    if (!SLUG.test(feature)) {
      problems.push(
        `${path} feature folder "${feature}" is not a valid feature slug; rename the folder to match ^[a-z0-9-]+$ so discovery derives a stable transcript-card identity`
      );
      return null;
    }
    return { entryKind, entryType, feature, sourcePath: path };
  },
};

/** Declarations of one kind, each with its siblings; anything wrong becomes a problem and drops the declaration. */
const collect = <Declaration extends object, Location, ViewProps>(
  records: readonly CatalogModule[],
  byPath: ReadonlyMap<string, CatalogModule>,
  problems: string[],
  kind: Kind<Declaration, Location, ViewProps>
): Found<Declaration, Location, ViewProps>[] => {
  const found: Found<Declaration, Location, ViewProps>[] = [];
  const exportedBy = new WeakMap<object, string>();
  for (const record of records) {
    const location = kind.locate(record.path, problems);
    if (location === null) {
      continue;
    }
    const exported = defaultExport(record.module);
    if (!exported.found) {
      problems.push(`${record.path} must default-export ${kind.factory}(...)`);
      continue;
    }
    const declaration = exported.value;
    if (!kind.isDeclaration(declaration)) {
      problems.push(
        `${record.path} default export must be created with ${kind.factory}(...)`
      );
      continue;
    }
    const before = problems.length;
    const previous = exportedBy.get(declaration);
    if (previous === undefined) {
      exportedBy.set(declaration, record.path);
    } else {
      problems.push(
        `The same ${kind.factory} declaration is exported by ${previous} and ${record.path}`
      );
    }
    problems.push(...kind.check(declaration, location));
    const view = kind.view(record.path, byPath, problems);
    const layout = kind.layered
      ? lazySibling(record.path, "layout.tsx", byPath, problems)
      : null;
    const loading = kind.layered
      ? eagerSibling(record.path, "loading.tsx", byPath, problems)
      : null;
    const errorView = kind.layered
      ? eagerSibling(record.path, "error.tsx", byPath, problems)
      : null;
    const viewPath = siblingPath(record.path, "view.tsx");
    if (view === null && !byPath.has(viewPath)) {
      problems.push(
        `${record.path} is missing lazy sibling "${viewPath}"; add view.tsx`
      );
    }
    if (problems.length === before && view !== null) {
      found.push({ declaration, errorView, layout, loading, location, view });
    }
  }
  return found;
};

const cardSchemaProblems = (
  cards: readonly Found<
    TranscriptCardDeclaration,
    CardLocation,
    TranscriptCardProps
  >[],
  schema: ReadonlyMap<string, ReadonlySet<string>> | undefined,
  problems: string[]
): void => {
  const owners = new Map<string, string>();
  for (const { location } of cards) {
    const key = `${location.entryKind}:${location.entryType}`;
    const owner = owners.get(key);
    if (owner === undefined) {
      owners.set(key, location.sourcePath);
    } else {
      problems.push(
        `Duplicate transcript-card protocol key "${key}" is declared by ${owner} and ${location.sourcePath}`
      );
    }
    if (schema === undefined) {
      continue;
    }
    const types = schema.get(location.entryKind);
    if (types === undefined) {
      problems.push(
        `${location.sourcePath} claims entry kind "${location.entryKind}", which the transcript schema does not define; known kinds are ${[...schema.keys()].toSorted().join(", ")}`
      );
    } else if (!types.has(location.entryType)) {
      problems.push(
        `${location.sourcePath} claims "${key}", which is not a transcript ${location.entryKind} type; nothing would ever dispatch to this card. Known types: ${[...types].toSorted().join(", ")}`
      );
    }
  }
};

const routeMountProblems = (
  nodes: readonly {
    readonly path: readonly string[];
    readonly location: EntrypointLocation;
    readonly value: Found<
      EntrypointDeclaration<unknown, unknown>,
      EntrypointLocation,
      SiblingProps["view.tsx"]
    >;
  }[],
  problems: string[]
): void => {
  const mounts = new Map<string, string>();
  for (const { location, path, value } of nodes) {
    if (tilesetRoleOf(tilesetOption(value.declaration)).tileset !== "route") {
      continue;
    }
    const parent = path.at(-2);
    const mount = `${location.surface}\u0000${parent ?? ""}`;
    const owner = mounts.get(mount);
    if (owner === undefined) {
      mounts.set(mount, location.sourcePath);
    } else {
      problems.push(
        `${owner} declares a tileset route beside ${location.sourcePath} on the ${location.surface} surface ${parent === undefined ? "at the top level" : `under ${parent}`}; each mount point holds at most one tileset route`
      );
    }
  }
};

/** The declaration's `tileset` option when it is a valid one (the checks reported anything else). */
const tilesetOption = (
  declaration: object
): Parameters<typeof tilesetRoleOf>[0] => {
  const { tileset } = entrypointShape(declaration) ?? {};
  if (typeof tileset === "boolean" || tileset === "route") {
    return tileset;
  }
  return isRouteConfig(tileset) ? tileset : undefined;
};

const byKey = <T>(
  items: readonly T[],
  keyOf: (item: T) => string
): Readonly<Record<string, T>> =>
  Object.fromEntries(items.map((item) => [keyOf(item), item]));

const toEntry = (
  found: Found<
    EntrypointDeclaration<unknown, unknown>,
    EntrypointLocation,
    SiblingProps["view.tsx"]
  >,
  id: string,
  path: readonly string[]
): CatalogEntry => {
  const { declaration, location } = found;
  const shape = entrypointShape(declaration) ?? {};
  const { errorView, layout, loading } = found;
  const { params } = shape;
  const { tileset, tilesetRoute } = tilesetRoleOf(tilesetOption(declaration));
  const entry: CatalogEntry = Object.freeze({
    budgetId: `${location.surface}:${location.feature}${location.segments.length === 0 ? "" : `/${location.segments.join("/")}`}`,
    feature: location.feature,
    id,
    kind: "entrypoint",
    label: labelOf(location.segment),
    path: Object.freeze([...path]),
    sourcePath: location.sourcePath,
    surface: location.surface,
    ...(shape.index === true ? { index: true as const } : {}),
    ...(tileset === undefined ? {} : { tileset }),
    ...(typeof shape.viewBoundary === "string"
      ? { viewBoundary: shape.viewBoundary }
      : {}),
  });
  registerEntry(entry, {
    ...entry,
    handle: declaration,
    shape,
    view: found.view,
    ...(isStandardSchema(params) ? { params } : {}),
    ...(tilesetRoute === undefined ? {} : { tilesetRoute }),
    ...(layout === null ? {} : { layout }),
    ...(loading === null ? {} : { loading }),
    ...(errorView === null ? {} : { errorView }),
  });
  return entry;
};

const isRouteConfig = (
  value: unknown
): value is { readonly role: "route" } & TilesetRouteConfig =>
  typeof value === "object" &&
  value !== null &&
  "role" in value &&
  value.role === "route";

const isStandardSchema = (value: unknown): value is StandardSchemaV1 =>
  typeof value === "object" && value !== null && "~standard" in value;

const toCard = (
  found: Found<TranscriptCardDeclaration, CardLocation, TranscriptCardProps>
): TranscriptCardEntry => {
  const { declaration, location } = found;
  const card: TranscriptCardEntry = Object.freeze({
    entryKind: location.entryKind,
    entryType: location.entryType,
    feature: location.feature,
    frame:
      declaration.frame ??
      (location.entryKind === "send-message" ? "message" : "timeline"),
    kind: "transcript-card",
    placeholderHeight: declaration.placeholderHeight,
    protocolKey: `${location.entryKind}:${location.entryType}`,
    sourcePath: location.sourcePath,
    ...(declaration.icon === undefined ? {} : { icon: declaration.icon }),
  });
  registerCard(card, { ...card, view: found.view });
  return card;
};

/**
 * Builds the entrypoint catalog from module records (what `import.meta.glob` gives; no bundler needed). Every
 * problem is collected and thrown as one `CatalogValidationError`; the catalog is deep-frozen, and discovery binds
 * each declaration to its id and surface, which is what makes `declaration.link()` work.
 */
export function buildCatalogFromModules<
  const S extends Surfaces = DefaultSurfaces,
>(modules: readonly CatalogModule[], options?: CatalogOptions<S>): Catalog<S>;
export function buildCatalogFromModules(
  modules: readonly CatalogModule[],
  options: CatalogOptions = {}
): Catalog {
  const surfaces = options.surfaces ?? defaultSurfaces;
  const problems: string[] = [];
  const records = modules
    .map((record) => ({
      module: record.module,
      path: normalizePath(record.path),
    }))
    .toSorted((a, b) => compareText(a.path, b.path));
  const byPath = new Map<string, CatalogModule>();
  for (const record of records) {
    if (record.path.length === 0) {
      problems.push("Catalog module paths must not be empty");
    } else if (byPath.has(record.path)) {
      problems.push(`${record.path} appears more than once in the module map`);
    } else {
      byPath.set(record.path, record);
    }
  }
  const trees = slotTrees(surfaces);
  const paths = new Set(byPath.keys());
  for (const record of records) {
    const problem = nearMissProblem(record.path, paths, trees);
    if (problem !== null) {
      problems.push(problem);
    }
  }
  const entrypoints = collect(
    records,
    byPath,
    problems,
    entrypointKind(surfaces)
  );
  const cards = collect(records, byPath, problems, cardKind);
  cardSchemaProblems(cards, options.transcriptCardSchema, problems);
  const tree = buildTree(
    entrypoints.map((found) => {
      const shape = entrypointShape(found.declaration) ?? {};
      return {
        location: found.location,
        value: found,
        ...(typeof shape.id === "string" ? { declaredId: shape.id } : {}),
        ...(shape.index === true ? { index: true as const } : {}),
      };
    })
  );
  problems.push(...tree.problems);
  routeMountProblems(tree.nodes, problems);
  for (const node of tree.nodes) {
    const bound = bindingOf(node.value.declaration);
    if (bound !== null && bound.id !== node.id) {
      problems.push(
        `${node.location.sourcePath} resolves a declaration already bound to entrypoint id "${bound.id}" as "${node.id}"`
      );
    }
  }
  if (problems.length > 0) {
    throw new CatalogValidationError(problems);
  }
  const entries = tree.nodes
    .map((node) => toEntry(node.value, node.id, node.path))
    .toSorted(
      (a, b) =>
        compareText(a.id, b.id) || compareText(a.sourcePath, b.sourcePath)
    );
  for (const node of tree.nodes) {
    bindDeclaration(node.value.declaration, {
      id: node.id,
      surface: node.location.surface,
    });
  }
  const cardEntries = cards
    .map(toCard)
    .toSorted(
      (a, b) =>
        compareText(a.protocolKey, b.protocolKey) ||
        compareText(a.sourcePath, b.sourcePath)
    );
  return Object.freeze({
    entrypoints: Object.freeze(entries),
    entrypointsById: Object.freeze(byKey(entries, (entry) => entry.id)),
    surfaces,
    transcriptCards: Object.freeze(cardEntries),
    transcriptCardsByProtocolKey: Object.freeze(
      byKey(cardEntries, (card) => card.protocolKey)
    ),
  });
}

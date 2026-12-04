import type { Surfaces } from "@/catalog/surfaces";
import { slotNames } from "@/catalog/surfaces";

export const DECLARATION_FILE = "entrypoint.ts";
export const LAZY_FILES = ["view.tsx", "layout.tsx"] as const;
export const EAGER_FILES = ["loading.tsx", "error.tsx"] as const;

/** Feature folders, nested segments and view boundaries are lowercase kebab slugs. */
export const SLUG = /^[a-z0-9-]+$/u;

export interface EntrypointLocation {
  readonly feature: string;
  /** The last nested folder, or the feature for a top-level entrypoint. */
  readonly segment: string;
  readonly segments: readonly string[];
  readonly sourcePath: string;
  readonly surface: string;
}

export const normalizePath = (path: string): string =>
  path.replaceAll("\\", "/").replaceAll(/\/+/gu, "/");

export const fileName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1);

export const folderOf = (path: string): string =>
  path.slice(0, path.lastIndexOf("/"));

export const siblingPath = (path: string, file: string): string =>
  `${folderOf(path)}/${file}`;

/** `entrypoint.ts` one folder up: where a nested entrypoint's parent lives. */
export const parentDeclarationPath = (path: string): string => {
  const folder = folderOf(path);
  return `${folderOf(folder)}/${DECLARATION_FILE}`;
};

const escape = (text: string): string =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

export const slotAlternation = (surfaces: Surfaces): string =>
  slotNames(surfaces).map(escape).join("|");

/** `<feature>/<slot>[/<nested>...]/entrypoint.ts`, anywhere in the path. */
export const locateEntrypoint = (
  path: string,
  surfaces: Surfaces
): EntrypointLocation | null => {
  const grammar = new RegExp(
    `(?:^|/)([^/]+)/(${slotAlternation(surfaces)})(?:/(.+))?/${escape(DECLARATION_FILE)}$`,
    "u"
  );
  const match = grammar.exec(path);
  const [, feature, surface, nested] = match ?? [];
  if (
    feature === undefined ||
    surface === undefined ||
    !Object.hasOwn(surfaces, surface)
  ) {
    return null;
  }
  const segments = nested?.split("/") ?? [];
  return {
    feature,
    segment: segments.at(-1) ?? feature,
    segments,
    sourcePath: path,
    surface,
  };
};

/** "agent-runs" becomes "Agent Runs". */
export const labelOf = (segment: string): string =>
  segment
    .split(/[-_]+/u)
    .filter((word) => word.length > 0)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(" ");

export const compareText = (a: string, b: string): number => {
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
};

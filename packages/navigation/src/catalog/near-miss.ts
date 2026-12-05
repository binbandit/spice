import { PRODUCT } from "@/brand";
import {
  DECLARATION_FILE,
  fileName,
  folderOf,
  slotAlternation,
} from "@/catalog/paths";
import type { Surfaces } from "@/catalog/surfaces";
import { slotNames } from "@/catalog/surfaces";

const named = (stem: string): RegExp =>
  new RegExp(`^${stem}s?\\.(?:ts|tsx|js|jsx)$`, "iu");

const ENTRYPOINT_LIKE = named("entrypoint");
const VIEW_LIKE = named("view");
const LOADING_LIKE = named("loading");
const ERROR_LIKE = named("error");
const PAGE_LIKE = named("page");
const LAYOUT_LIKE = named("layout");
const ROUTE_LIKE = named("route");
const CARD_LIKE = named("card");
const RESERVED_VIEW_FILE = /^(?:view|layout|loading|error)\.tsx$/u;
const CARD_TREE_FILE = /(?:^|\/)[^/]+\/cards\/[^/]+\/[^/]+\/[^/]+$/u;
const UNDECLARED_SLOT = /(?:^|\/)[^/]+\/(?<slot>[^/]+)\/entrypoint\.ts$/u;

interface SlotTrees {
  readonly slots: string;
  readonly rootFile: RegExp;
  readonly nestedFile: RegExp;
  readonly treeFile: RegExp;
}

export const slotTrees = (surfaces: Surfaces): SlotTrees => {
  const slots = `(?:${slotAlternation(surfaces)})`;
  return {
    nestedFile: new RegExp(`(?:^|/)[^/]+/${slots}/.+/[^/]+$`, "u"),
    rootFile: new RegExp(`(?:^|/)[^/]+/${slots}/[^/]+$`, "u"),
    slots: slotNames(surfaces).join(", "),
    treeFile: new RegExp(`(?:^|/)[^/]+/${slots}(?:/.+)?/[^/]+$`, "u"),
  };
};

const rename = (path: string, file: string, to: string): string =>
  `${path} uses near-miss filename "${file}"; rename it to "${to}"`;

const entrypointFileMistake = (path: string, file: string): string | null => {
  if (file !== DECLARATION_FILE && ENTRYPOINT_LIKE.test(file)) {
    return rename(path, file, DECLARATION_FILE);
  }
  const reserved: readonly [RegExp, string][] = [
    [VIEW_LIKE, "view.tsx"],
    [LOADING_LIKE, "loading.tsx"],
    [ERROR_LIKE, "error.tsx"],
  ];
  for (const [pattern, intended] of reserved) {
    if (file !== intended && pattern.test(file)) {
      return rename(path, file, intended);
    }
  }
  if (PAGE_LIKE.test(file)) {
    return rename(path, file, "view.tsx");
  }
  if (file !== "layout.tsx" && LAYOUT_LIKE.test(file)) {
    return rename(path, file, "layout.tsx");
  }
  if (ROUTE_LIKE.test(file)) {
    return `${path} uses web-framework filename "${file}"; ${PRODUCT} features have no route files. Navigation identity derives from the feature folder path, and request-style handlers belong to the host extension owner under host/extensions`;
  }
  return null;
};

const cardFileMistake = (path: string, file: string): string | null => {
  if (file !== "card.ts" && CARD_LIKE.test(file)) {
    return rename(path, file, "card.ts");
  }
  if (file !== "view.tsx" && VIEW_LIKE.test(file)) {
    return rename(path, file, "view.tsx");
  }
  if (file !== "loading.tsx" && LOADING_LIKE.test(file)) {
    return rename(path, file, "loading.tsx");
  }
  if (PAGE_LIKE.test(file)) {
    return rename(path, file, "view.tsx");
  }
  if (LAYOUT_LIKE.test(file)) {
    return `${path} uses web-framework filename "${file}"; ${PRODUCT} cards have no layout files. Chat owns the row frame around a card body, and a card only picks its frame in defineTranscriptCard; make this an ordinary colocated component instead`;
  }
  if (ROUTE_LIKE.test(file)) {
    return `${path} uses web-framework filename "${file}"; ${PRODUCT} cards have no route files. Card identity derives from the cards/<kind>/<type> folder path, and request-style handlers belong to the host extension owner under host/extensions`;
  }
  return null;
};

/**
 * Files that look like they were meant to be Spice files but are named or placed so discovery would miss them:
 * an entrypoint under an undeclared slot, a reserved view file without its entrypoint, near-miss names.
 */
export const nearMissProblem = (
  path: string,
  paths: ReadonlySet<string>,
  trees: SlotTrees
): string | null => {
  const file = fileName(path);
  const folder = folderOf(path);
  const looksLikeDeclaration =
    file !== DECLARATION_FILE && ENTRYPOINT_LIKE.test(file);
  const inEntrypointFolder =
    trees.rootFile.test(path) ||
    (trees.nestedFile.test(path) &&
      (paths.has(`${folder}/${DECLARATION_FILE}`) ||
        (looksLikeDeclaration &&
          paths.has(`${folderOf(folder)}/${DECLARATION_FILE}`))));
  const inSlotTree = trees.treeFile.test(path);
  const undeclaredSlot = inSlotTree
    ? undefined
    : UNDECLARED_SLOT.exec(path)?.groups?.slot;
  if (undeclaredSlot !== undefined) {
    return `${path} sits under "${undeclaredSlot}", which is not a declared slot; the slots are ${trees.slots}. Declare it with declareSurfaces or move the entrypoint`;
  }
  if (
    inSlotTree &&
    RESERVED_VIEW_FILE.test(file) &&
    !paths.has(`${folder}/${DECLARATION_FILE}`)
  ) {
    return `${path} uses reserved filename "${file}" without a sibling entrypoint.ts; add the entrypoint or rename this ordinary component`;
  }
  if (inEntrypointFolder) {
    const mistake = entrypointFileMistake(path, file);
    if (mistake !== null) {
      return mistake;
    }
  }
  return CARD_TREE_FILE.test(path) ? cardFileMistake(path, file) : null;
};

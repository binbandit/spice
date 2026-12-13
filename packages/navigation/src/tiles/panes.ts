import { locationText, sameLink } from "@/links/link";
import type { Link } from "@/links/link";
import type { PaneNode, Panes, Side, SplitNode, TileRow } from "@/tiles/types";

/** Ratios a pane removal leaves stay inside these bounds, so no pane collapses to nothing. */
const MIN_RATIO = 0.02;
const MAX_RATIO = 0.98;
const EVEN = 0.5;
const EPSILON = 1e-9;

/** The panes from left to right (top to bottom). */
export const listTilePanes = (panes: Panes): readonly PaneNode[] =>
  panes.kind === "pane"
    ? [panes]
    : [
        ...listTilePanes(panes.children[0]),
        ...listTilePanes(panes.children[1]),
      ];

export const findPane = (panes: Panes, id: string): PaneNode | null =>
  listTilePanes(panes).find((pane) => pane.id === id) ?? null;

/** The next free `p<n>` id. */
export const nextPaneId = (panes: Panes): string => {
  const used = listTilePanes(panes).flatMap((pane) => {
    const match = /^p(?<n>\d+)$/u.exec(pane.id);
    return match?.groups?.n === undefined ? [] : [Number(match.groups.n)];
  });
  return `p${String(Math.max(0, ...used) + 1)}`;
};

const splitOf = (
  direction: SplitNode["direction"],
  children: readonly [Panes, Panes],
  ratio: number | undefined
): SplitNode => {
  const even = ratio === undefined || Math.abs(ratio - EVEN) < EPSILON;
  return even
    ? { children, direction, kind: "split" }
    : { children, direction, kind: "split", ratio };
};

const ratioOf = (split: SplitNode): number => split.ratio ?? EVEN;

/** Replaces every pane `change` maps to something else, sharing untouched subtrees. */
export const mapPanes = (
  panes: Panes,
  change: (pane: PaneNode) => Panes
): Panes => {
  if (panes.kind === "pane") {
    return change(panes);
  }
  const [first, second] = panes.children;
  const left = mapPanes(first, change);
  const right = mapPanes(second, change);
  return left === first && right === second
    ? panes
    : splitOf(panes.direction, [left, right], panes.ratio);
};

export const updatePane = (
  panes: Panes,
  id: string,
  change: (pane: PaneNode) => PaneNode
): Panes => mapPanes(panes, (pane) => (pane.id === id ? change(pane) : pane));

/** Splits pane `id`, putting `inserted` on `side` of it; the two share its area evenly. */
export const splitPane = (
  panes: Panes,
  id: string,
  side: Side,
  inserted: PaneNode
): Panes =>
  mapPanes(panes, (pane) => {
    if (pane.id !== id) {
      return pane;
    }
    const direction = side === "left" || side === "right" ? "row" : "column";
    const after = side === "right" || side === "bottom";
    return splitOf(
      direction,
      after ? [pane, inserted] : [inserted, pane],
      undefined
    );
  });

const clampRatio = (ratio: number): number =>
  Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio));

/**
 * Removes pane `id`; every other pane keeps its area and the removed one's area goes to them by proportion, so
 * the ratios on its path are recomputed (and clamped). `kept` is the share of the node's area that remains.
 */
const removeFrom = (
  panes: Panes,
  id: string
): { readonly node: Panes | null; readonly kept: number } => {
  if (panes.kind === "pane") {
    return panes.id === id ? { kept: 0, node: null } : { kept: 1, node: panes };
  }
  const ratio = ratioOf(panes);
  const [first, second] = panes.children;
  const left = removeFrom(first, id);
  const right = removeFrom(second, id);
  if (left.node === first && right.node === second) {
    return { kept: 1, node: panes };
  }
  const leftArea = ratio * left.kept;
  const rightArea = (1 - ratio) * right.kept;
  if (left.node === null) {
    return { kept: rightArea, node: right.node };
  }
  if (right.node === null) {
    return { kept: leftArea, node: left.node };
  }
  return {
    kept: leftArea + rightArea,
    node: splitOf(
      panes.direction,
      [left.node, right.node],
      clampRatio(leftArea / (leftArea + rightArea))
    ),
  };
};

/** The layout without pane `id`; null when it was the only pane. */
export const removePane = (panes: Panes, id: string): Panes | null =>
  removeFrom(panes, id).node;

/**
 * The pane next to `id` across its parent split: in the sibling subtree, the pane on the edge `id` shares (its
 * first when `id` came first, its last otherwise). Null for a lone pane or an unknown id.
 */
export const siblingPaneOf = (panes: Panes, id: string): string | null => {
  if (panes.kind === "pane") {
    return null;
  }
  const [first, second] = panes.children;
  if (first.kind === "pane" && first.id === id) {
    return listTilePanes(second)[0]?.id ?? null;
  }
  if (second.kind === "pane" && second.id === id) {
    return listTilePanes(first).at(-1)?.id ?? null;
  }
  return siblingPaneOf(first, id) ?? siblingPaneOf(second, id);
};

/** The layout without its empty panes; null when every pane is empty. */
export const withoutEmptyPanes = (panes: Panes): Panes | null => {
  let left: Panes | null = panes;
  for (const pane of listTilePanes(panes)) {
    if (left !== null && pane.tabs.length === 0) {
      left = removePane(left, pane.id);
    }
  }
  return left;
};

/**
 * Sets the ratio of the split at `path` (child indices from the root). Any ratio strictly inside (0, 1) is kept
 * as given (dragging is the user's call); 0, 1 and anything outside are ignored; an even split drops the field.
 */
export const resizeSplit = (
  panes: Panes,
  path: readonly (0 | 1)[],
  ratio: number
): Panes => {
  if (!(Number.isFinite(ratio) && ratio > 0 && ratio < 1)) {
    return panes;
  }
  if (panes.kind === "pane") {
    return panes;
  }
  const [step, ...rest] = path;
  if (step === undefined) {
    return splitOf(panes.direction, panes.children, ratio);
  }
  const child = panes.children[step];
  const resized = resizeSplit(child, rest, ratio);
  if (resized === child) {
    return panes;
  }
  const children: readonly [Panes, Panes] =
    step === 0 ? [resized, panes.children[1]] : [panes.children[0], resized];
  return splitOf(panes.direction, children, panes.ratio);
};

export const swapPanes = (panes: Panes, a: string, b: string): Panes => {
  const first = findPane(panes, a);
  const second = findPane(panes, b);
  if (first === null || second === null || a === b) {
    return panes;
  }
  return mapPanes(panes, (pane) => {
    if (pane.id === a) {
      return second;
    }
    return pane.id === b ? first : pane;
  });
};

/** Moves pane `id` to `side` of pane `target`. */
export const movePane = (
  panes: Panes,
  id: string,
  target: string,
  side: Side
): Panes => {
  const moved = findPane(panes, id);
  if (moved === null || id === target || findPane(panes, target) === null) {
    return panes;
  }
  const rest = removePane(panes, id);
  return rest === null ? panes : splitPane(rest, target, side, moved);
};

// ---- tabs

const textOf = (link: Link): string | null => locationText(link);

export const activeTab = (pane: PaneNode): Link | null =>
  pane.tabs[pane.active] ?? null;

/** The focused pane's active tab of a row. */
export const focusedTileTab = (row: TileRow | null): Link | null => {
  if (row === null) {
    return null;
  }
  const pane = findPane(row.layout.panes, row.focus);
  return pane === null ? null : activeTab(pane);
};

/** The tab's index in the pane, by link text. */
export const tabIndex = (pane: PaneNode, link: Link): number =>
  pane.tabs.findIndex((tab) => sameLink(tab, link));

const withoutPreview = (
  previews: PaneNode["previews"],
  text: string | null
): PaneNode["previews"] => {
  if (previews === undefined || text === null) {
    return previews;
  }
  const kept = Object.entries(previews).filter(([, tab]) => tab !== text);
  if (kept.length === Object.keys(previews).length) {
    return previews;
  }
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
};

const paneWith = (
  pane: PaneNode,
  tabs: readonly Link[],
  active: number,
  previews: PaneNode["previews"]
): PaneNode => {
  const clamped =
    tabs.length === 0 ? 0 : Math.min(Math.max(active, 0), tabs.length - 1);
  const base = {
    active: clamped,
    id: pane.id,
    kind: "pane",
    tabs,
    window: pane.window,
  } as const;
  return previews === undefined ? base : { ...base, previews };
};

/**
 * Adds `link` (at `index`, else at the end), or activates it when the pane already has it. A preview class makes
 * it replace that class's current preview tab in place and become the preview.
 */
export const insertTab = (
  pane: PaneNode,
  link: Link,
  options: {
    readonly index?: number;
    readonly activate?: boolean;
    readonly preview?: string;
  } = {}
): PaneNode => {
  const activate = options.activate ?? true;
  const existing = tabIndex(pane, link);
  if (existing !== -1) {
    return activate ? activateTab(pane, existing) : pane;
  }
  const text = textOf(link);
  const previewText =
    options.preview === undefined
      ? undefined
      : pane.previews?.[options.preview];
  const replaced =
    previewText === undefined
      ? -1
      : pane.tabs.findIndex((tab) => textOf(tab) === previewText);
  if (replaced !== -1 && options.preview !== undefined) {
    const previews = { ...pane.previews, [options.preview]: text ?? "" };
    return paneWith(
      pane,
      pane.tabs.with(replaced, link),
      activate ? replaced : pane.active,
      previews
    );
  }
  const at =
    options.index === undefined
      ? pane.tabs.length
      : Math.min(Math.max(options.index, 0), pane.tabs.length);
  const tabs = pane.tabs.toSpliced(at, 0, link);
  const shifted =
    at <= pane.active && pane.tabs.length > 0 ? pane.active + 1 : pane.active;
  const previews =
    options.preview === undefined || text === null
      ? pane.previews
      : { ...pane.previews, [options.preview]: text };
  return paneWith(pane, tabs, activate ? at : shifted, previews);
};

export const activateTab = (pane: PaneNode, index: number): PaneNode =>
  index === pane.active || index < 0 || index >= pane.tabs.length
    ? pane
    : paneWith(pane, pane.tabs, index, pane.previews);

/** Removes tab `index`; when it was active, `successor` (an index into the remaining tabs) becomes active. */
export const removeTab = (
  pane: PaneNode,
  index: number,
  successor: number
): PaneNode => {
  const tab = pane.tabs[index];
  if (tab === undefined) {
    return pane;
  }
  const tabs = pane.tabs.toSpliced(index, 1);
  let { active } = pane;
  if (index === pane.active) {
    active = successor;
  } else if (index < pane.active) {
    active -= 1;
  }
  return paneWith(
    pane,
    tabs,
    active,
    withoutPreview(pane.previews, textOf(tab))
  );
};

/** Keeps tab `index` for good: it stops being a preview. */
export const pinTab = (pane: PaneNode, index: number): PaneNode => {
  const tab = pane.tabs[index];
  if (tab === undefined) {
    return pane;
  }
  const previews = withoutPreview(pane.previews, textOf(tab));
  return previews === pane.previews
    ? pane
    : paneWith(pane, pane.tabs, pane.active, previews);
};

/** The preview class tab `link` is a preview of, if any. */
export const previewClassOf = (pane: PaneNode, link: Link): string | null => {
  const text = textOf(link);
  const found = Object.entries(pane.previews ?? {}).find(
    ([, tab]) => tab === text
  );
  return found?.[0] ?? null;
};

export const replaceTabs = (
  panes: Panes,
  replace: (tab: Link) => Link | null
): Panes =>
  mapPanes(panes, (pane) => {
    let changed = false;
    const tabs: Link[] = [];
    let { active, previews } = pane;
    for (const [index, tab] of pane.tabs.entries()) {
      const next = replace(tab);
      if (next !== tab) {
        changed = true;
        const preview = previewClassOf(pane, tab);
        if (preview !== null) {
          const text = locationText(next);
          previews =
            text === null
              ? withoutPreview(previews, textOf(tab))
              : { ...previews, [preview]: text };
        }
      }
      if (next === null) {
        if (index < pane.active) {
          active -= 1;
        }
      } else {
        tabs.push(next);
      }
    }
    return changed ? paneWith(pane, tabs, active, previews) : pane;
  });

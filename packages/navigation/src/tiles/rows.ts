import type { EntryRecord } from "@/catalog/records";
import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import type { TileFocus } from "@/state/types";
import {
  activateTab,
  activeTab,
  findPane,
  listTilePanes,
  previewClassOf,
  updatePane,
} from "@/tiles/panes";
import type { Panes, Side, TileRow } from "@/tiles/types";

export const isRecord = (
  value: unknown
): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** A fresh `t-<8 hex>` tileset id. */
export const freshId = (taken: (id: string) => boolean): string => {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    const id = `t-${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    if (!taken(id)) {
      return id;
    }
  }
};

const textsOf = (row: TileRow): Set<string | null> =>
  new Set(
    listTilePanes(row.layout.panes).flatMap((pane) =>
      pane.tabs.map((tab) => locationText(tab))
    )
  );

/** The tabs `next` has that `previous` lacks. */
export const addedTabs = (
  previous: TileRow,
  next: TileRow
): readonly Link[] => {
  const known = textsOf(previous);
  return listTilePanes(next.layout.panes).flatMap((pane) =>
    pane.tabs.filter((tab) => !known.has(locationText(tab)))
  );
};

/** The tabs a row change takes off screen: those `next` lost, and active ones it no longer shows. */
export const departingTabs = (
  previous: TileRow,
  next: TileRow | null
): readonly Link[] => {
  const kept = next === null ? new Set<string | null>() : textsOf(next);
  const shown = new Set(
    next === null
      ? []
      : listTilePanes(next.layout.panes).map((pane) => {
          const tab = activeTab(pane);
          return tab === null ? null : locationText(tab);
        })
  );
  // A tab leaves when it closes, or when it was its pane's active tab and the change hides it.
  return listTilePanes(previous.layout.panes).flatMap((pane) =>
    pane.tabs.filter((tab, at) => {
      const text = locationText(tab);
      return !kept.has(text) || (at === pane.active && !shown.has(text));
    })
  );
};

export const focusOf = (row: TileRow): TileFocus => {
  const pane = findPane(row.layout.panes, row.focus);
  const tab = pane === null ? null : activeTab(pane);
  const preview =
    pane === null || tab === null ? null : previewClassOf(pane, tab);
  return {
    index: pane?.active ?? 0,
    pane: row.focus,
    tab: tab === null ? null : locationText(tab),
    ...(preview === null ? {} : { preview }),
  };
};

/** The row with `panes`, focusing `focus` (or the first pane when that one is gone). */
export const withPanes = (
  row: TileRow,
  panes: Panes,
  focus = row.focus
): TileRow => {
  const focusable =
    findPane(panes, focus) === null
      ? (listTilePanes(panes)[0]?.id ?? focus)
      : focus;
  return { focus: focusable, layout: { ...row.layout, panes } };
};

/** Where a split puts the new pane by default. */
export const sideOf = (direction: "row" | "column"): Side =>
  direction === "row" ? "right" : "bottom";

/** The row focused on `position`: its pane, and the tab by text (else by index). */
export const restoredFocus = (
  row: TileRow,
  position: {
    readonly pane: string;
    readonly tab: string | null;
    readonly index?: number;
  }
): TileRow => {
  const pane = findPane(row.layout.panes, position.pane);
  if (pane === null) {
    return row;
  }
  const byText = pane.tabs.findIndex(
    (tab) => locationText(tab) === position.tab
  );
  const at = byText === -1 ? (position.index ?? pane.active) : byText;
  const activated = activateTab(pane, at);
  if (activated === pane && row.focus === position.pane) {
    return row;
  }
  return withPanes(
    row,
    updatePane(row.layout.panes, pane.id, () => activated),
    pane.id
  );
};

/** The route link naming tileset `id`, with the params the route inherits from its seed tab. */
export const routeLinkFor = (
  route: EntryRecord,
  tab: Link,
  id: string
): Link => {
  const inherited = (route.tilesetRoute?.inherit ?? []).flatMap((name) =>
    isRecord(tab.params) && Object.hasOwn(tab.params, name)
      ? [[name, tab.params[name]] as const]
      : []
  );
  return route.handle.link({
    ...Object.fromEntries(inherited),
    tilesetId: id,
  });
};

/** The row with one empty pane, where its focused (or first) pane was. */
export const emptied = (row: TileRow): TileRow => {
  const [first] = listTilePanes(row.layout.panes);
  const kept = findPane(row.layout.panes, row.focus) ?? first;
  const pane = {
    active: 0,
    id: kept?.id ?? "p1",
    kind: "pane",
    tabs: [],
    window: kept?.window ?? "main",
  } as const;
  return { focus: pane.id, layout: { ...row.layout, panes: pane } };
};

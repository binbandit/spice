import type { ReadableStore } from "@usespice/core";

import type { Disposition, TilesetRouteConfig } from "@/entrypoints/types";
import type { Link } from "@/links/link";
import type { HistoryMode } from "@/links/outcomes";

export type Side = "left" | "right" | "top" | "bottom";

export type Panes =
  | {
      readonly kind: "split";
      readonly direction: "row" | "column";
      /** The first child's share, inside (0, 1); absent means an even split. */
      readonly ratio?: number;
      readonly children: readonly [Panes, Panes];
    }
  | {
      readonly kind: "pane";
      readonly id: string;
      readonly window: string;
      readonly tabs: readonly Link[];
      readonly active: number;
      /** Per preview class, the text of the tab that is still a preview (the next preview open replaces it). */
      readonly previews?: Readonly<Record<string, string>>;
    };

export type PaneNode = Extract<Panes, { readonly kind: "pane" }>;
export type SplitNode = Extract<Panes, { readonly kind: "split" }>;

export interface TileLayout {
  readonly id: string;
  readonly name: string;
  readonly panes: Panes;
  /** The tileset route link that shows this tileset in a slot. */
  readonly route?: Link;
  readonly focus?: string;
  readonly lastShown?: number;
  readonly key?: string;
}

export interface TileRow {
  readonly layout: TileLayout;
  /** The focused pane. */
  readonly focus: string;
}

export interface TilesetReader {
  /** Tileset ids, oldest first. */
  readonly index: ReadableStore<readonly string[]>;
  /** The tileset most recently shown in a slot, while one is shown. */
  readonly focused: ReadableStore<string | null>;
  readonly row: (tilesetId: string) => ReadableStore<TileRow | null>;
  /** Settles once saved tilesets were loaded (at once without persistence). */
  readonly settled: () => Promise<unknown>;
}

export interface OpenOptions {
  readonly history?: HistoryMode;
  readonly disposition?: Disposition;
  /** For a tab of a shown tileset: `new` (a split), `replace` (the active tab), `focused`, or a pane id. */
  readonly pane?: string;
  readonly side?: Side;
  readonly activate?: boolean;
  readonly index?: number;
  /** A preview class: the tab replaces that class's preview tab in place. */
  readonly preview?: string;
  readonly key?: string;
  readonly reveal?: "existing";
}

/** Tile operations; on the runtime's actions they act on the focused tileset, on `tileset(id)` on that one. */
export interface TileActions {
  readonly split: (
    direction: "row" | "column",
    options?: {
      readonly side?: Side;
      readonly tab?: Link;
      readonly with?: Link;
      readonly paneId?: string;
      readonly newPaneId?: string;
      readonly focus?: boolean;
      readonly history?: HistoryMode;
    }
  ) => void;
  readonly openInPane: (
    link: Link,
    paneId: string,
    options?: {
      readonly activate?: boolean;
      readonly index?: number;
      readonly history?: HistoryMode;
    }
  ) => void;
  readonly moveTab: (
    from: { readonly paneId: string; readonly index: number },
    toPaneId: string,
    options?: { readonly index?: number; readonly history?: HistoryMode }
  ) => void;
  readonly movePane: (
    paneId: string,
    toPaneId: string,
    side: Side,
    options?: { readonly history?: HistoryMode }
  ) => void;
  readonly swapPanes: (a: string, b: string) => void;
  readonly resizeSplit: (path: readonly (0 | 1)[], ratio: number) => void;
  readonly closePane: (
    paneId: string,
    options?: { readonly remember?: boolean; readonly history?: HistoryMode }
  ) => void;
  readonly focusPane: (
    paneId: string,
    options?: { readonly history?: HistoryMode }
  ) => void;
  readonly activateTab: (
    paneId: string,
    index: number,
    options?: { readonly history?: HistoryMode }
  ) => void;
  readonly closeTab: (
    paneId: string,
    index: number,
    options?: {
      readonly successor?: TilesetRouteConfig["close"] | number;
      readonly history?: HistoryMode;
      readonly remember?: boolean;
    }
  ) => void;
  /** Keeps a preview tab: the next preview open adds a tab instead of replacing it. */
  readonly pinTab: (paneId: string, index: number) => void;
  readonly restoreFocus: (position: {
    readonly pane: string;
    readonly tab: string | null;
    readonly index?: number;
    readonly preview?: string;
  }) => void;
  readonly setPanes: (
    panes: Panes,
    options?: { readonly focus?: string; readonly history?: HistoryMode }
  ) => void;
}

export interface TilesetActions extends TileActions {
  readonly tileset: (tilesetId: string) => TileActions;
  /** Tile actions on the tileset `slot` shows. */
  readonly tilesetOn: (slot: string) => TileActions;
  /** A tileset for `tab` laid out as `panes`, its route opened unless `open: false`; null when a tab cannot open as one. */
  readonly createTileset: (
    tab: Link,
    panes: Panes,
    options?: {
      readonly focus?: string;
      readonly name?: string;
      readonly open?: boolean;
    }
  ) => string | null;
  /** A tileset for the id `route` names, holding `tab`; false when that id has a tileset or `route` is no route. */
  readonly createTilesetAt: (
    route: Link,
    tab: Link,
    options?: {
      readonly paneId?: string;
      readonly name?: string;
      readonly open?: boolean;
    }
  ) => boolean;
  readonly closeTileset: (tilesetId: string) => void;
  /** Closes every tab showing `link`. */
  readonly closeTabs: (link: Link) => void;
  /** Rewrites tabs showing `from` to `to` (a draft that became real), in history too. */
  readonly retargetTabs: (
    from: Link,
    to: Link,
    options?: { readonly tilesets?: readonly string[] }
  ) => void;
  /** Puts the most recently closed tab back where it was; false when there is none to reopen. */
  readonly reopenClosedTab: (options?: {
    readonly tilesets?: readonly string[];
  }) => boolean;
}

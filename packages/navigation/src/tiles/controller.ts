import type { ReadableStore } from "@usespice/core";
import type { Clock } from "@usespice/scheduling";

import type { Link } from "@/links/link";
import { entryOf } from "@/runtime/context";
import type { NavOutcome, RuntimeContext } from "@/runtime/context";
import { TileRedirects } from "@/runtime/tile-redirects";
import { topOf } from "@/state/committed";
import type { Committed } from "@/state/committed";
import { sameFocus } from "@/state/history";
import { createTilesCore } from "@/tiles/core";
import type { TilesCore } from "@/tiles/core";
import type { KeepAlive } from "@/tiles/keep";
import { closeGoneKeyedRows, perKeyRoutes, rekeyRow } from "@/tiles/keyed";
import {
  activateTab,
  findPane,
  focusedTileTab,
  insertTab,
  listTilePanes,
  tabIndex,
  updatePane,
} from "@/tiles/panes";
import { routeOpen } from "@/tiles/route-open";
import {
  focusOf,
  freshId,
  restoredFocus,
  routeLinkFor,
  withPanes,
} from "@/tiles/rows";
import { changeTabs } from "@/tiles/tab-changes";
import { scopedTileActions } from "@/tiles/tile-actions";
import type {
  OpenOptions,
  TileLayout,
  TileRow,
  TilesetActions,
  TilesetReader,
} from "@/tiles/types";
import type { RenderSink } from "@/tracing/types";

export interface TilesPersistence {
  readonly load: () => Promise<readonly TileLayout[] | null>;
  readonly save: (layouts: readonly TileLayout[]) => void;
  readonly onLoadError?: (error: unknown) => void;
  readonly onSaveError?: (error: unknown) => void;
}

export interface TilesHost {
  readonly clock: Clock;
  readonly tileFocus: RenderSink["tileFocus"];
  /** The runtime's `open`, used to show a tileset's route. */
  readonly open: (link: Link, options?: OpenOptions) => Promise<NavOutcome>;
  readonly persistence?: TilesPersistence;
}

export interface Tiles {
  readonly reader: TilesetReader;
  readonly redirects: TileRedirects;
  readonly actions: TilesetActions;
  readonly slots: {
    readonly show: (slot: string) => void;
    readonly hide: (slot: string) => void;
  };
  readonly keep: KeepAlive;
  /** True until saved tilesets are loaded: opens wait, and routes of unknown tilesets still count as live. */
  readonly loading: () => boolean;
  /** Routes an open of a tab into the tileset its slot shows; null when the open is no tile write. */
  readonly routeOpen: (
    link: Link,
    options: OpenOptions,
    signal: AbortSignal
  ) => Promise<NavOutcome> | null;
  /** What a following slot keys on: a tileset route stands for its focused tab. */
  readonly keyLink: (link: Link) => Link | null;
  /** Closes every tab the facts made unavailable. */
  readonly closeUnavailableTabs: () => void;
  /**
   * False for a route whose tileset is gone (history drops such entries). A per-key route that is `shown` stays: its
   * slot closes in place.
   */
  readonly isLive: (link: Link, shown: boolean) => boolean;
  readonly afterCommit: () => void;
  /**
   * Rekeys a following slot: its per-key row moves (or merges) first, then `move` moves the follow memory, given
   * what the new key should remember when the rows merged.
   */
  readonly rekey: (
    slot: string,
    change: { readonly from: string; readonly to: string },
    move: (carried: Committed | undefined) => void
  ) => void;
}

/** Loads saved tilesets into the rows; until it settles, opens wait and routes of unknown tilesets stay live. */
const loadSaved = async (
  core: TilesCore,
  persistence: TilesPersistence,
  afterCommit: () => void
): Promise<void> => {
  let loaded: readonly TileLayout[] | null;
  try {
    loaded = await persistence.load();
  } catch (error) {
    core.finishLoading();
    persistence.onLoadError?.(error);
    return;
  }
  core.finishLoading();
  for (const layout of loaded ?? []) {
    const panes = core.withoutUnavailable(layout.panes);
    const [first] = panes === null ? [] : listTilePanes(panes);
    if (
      core.rowOf(layout.id) === null &&
      panes !== null &&
      first !== undefined
    ) {
      core.addRow({ ...layout, panes }, layout.focus ?? first.id);
    }
  }
  afterCommit();
};

/** Tilesets: rows of panes and tabs behind tileset routes, their persistence, and keep-alive of their tiles. */
export const createTiles = (
  context: RuntimeContext,
  host: TilesHost
): Tiles => {
  const keyedRoutes = perKeyRoutes(context.catalog);
  const core = createTilesCore(context, host, () => redirects.prune());
  const redirects = new TileRedirects(core);
  const {
    addRow,
    canBeTab,
    canOpen,
    catalog,
    isPerKey,
    closeTileset,
    configOf,
    enforceMaxRows,
    focused,
    index,
    keep,
    memory,
    openRoute,
    persist,
    routeEntryFor,
    routeIdOf,
    rowOf,
    rowStore,
    shownTilesets,
    store,
    write,
  } = core;
  let shownBefore = new Set<string>();

  const actions: TilesetActions = {
    ...scopedTileActions(core, () => focused.get()),
    closeTabs: (link) => {
      void changeTabs(core, link, null);
    },
    closeTileset,
    createTileset: (tab, panes, options = {}) => {
      const tabEntry = canBeTab(tab);
      const route = tabEntry === null ? null : routeEntryFor(tabEntry);
      // A per-key route's rows come from its keys, not from ad-hoc tilesets.
      if (
        route === null ||
        isPerKey(route) ||
        listTilePanes(panes).length === 0 ||
        !listTilePanes(panes).every((pane) => pane.tabs.every(canOpen))
      ) {
        return null;
      }
      const id = freshId((candidate) => rowOf(candidate) !== null);
      const routeLink = routeLinkFor(route, tab, id);
      addRow(
        {
          id,
          name: options.name ?? `Split ${String(index.get().length + 1)}`,
          panes,
          route: routeLink,
        },
        options.focus ?? listTilePanes(panes)[0]?.id ?? "p1"
      );
      enforceMaxRows(route, id);
      if (options.open !== false) {
        openRoute(routeLink);
      }
      return id;
    },
    createTilesetAt: (route, tab, options = {}) => {
      const id = routeIdOf(route);
      const routeEntry = entryOf(catalog, route);
      // One tab makes one pane, which a route that needs more would close at once.
      if (
        id === null ||
        rowOf(id) !== null ||
        canBeTab(tab) === null ||
        (routeEntry?.tilesetRoute?.minPanes ?? 1) > 1
      ) {
        return false;
      }
      const paneId = options.paneId ?? "p1";
      addRow(
        {
          id,
          name: options.name ?? `Tileset ${String(index.get().length + 1)}`,
          panes: {
            active: 0,
            id: paneId,
            kind: "pane",
            tabs: [tab],
            window: "main",
          },
          route,
        },
        paneId
      );
      if (routeEntry !== null) {
        enforceMaxRows(routeEntry, id);
      }
      if (options.open !== false) {
        openRoute(route);
      }
      return true;
    },
    reopenClosedTab: (options = {}) => {
      for (
        let closed = memory.takeClosed(options.tilesets);
        closed !== null;
        closed = memory.takeClosed(options.tilesets)
      ) {
        const row = rowOf(closed.tilesetId);
        const { tab } = closed;
        if (row === null || !canOpen(tab)) {
          continue;
        }
        const existing = listTilePanes(row.layout.panes).find(
          (pane) => tabIndex(pane, tab) !== -1
        );
        if (existing !== undefined) {
          if (configOf(closed.tilesetId)?.reopen?.existing !== "activate") {
            continue;
          }
          const at = tabIndex(existing, tab);
          void write(closed.tilesetId, (current) =>
            withPanes(
              current,
              updatePane(current.layout.panes, existing.id, (pane) =>
                activateTab(pane, at)
              ),
              existing.id
            )
          );
          return true;
        }
        const target =
          findPane(row.layout.panes, closed.pane) ??
          findPane(row.layout.panes, row.focus);
        if (target === null) {
          continue;
        }
        void write(closed.tilesetId, (current) =>
          withPanes(
            current,
            updatePane(current.layout.panes, target.id, (pane) =>
              insertTab(pane, tab, { index: closed.index })
            ),
            target.id
          )
        );
        return true;
      }
      return false;
    },
    retargetTabs: (from, to, options) => {
      void changeTabs(core, from, to, options?.tilesets);
    },
    tileset: (id) => scopedTileActions(core, () => id),
    tilesetOn: (slot) =>
      scopedTileActions(core, () => {
        const top = topOf(
          store.getCanonicalSnapshot().surfaces[slot]?.committed ?? null
        );
        return top === null ? null : routeIdOf(top);
      }),
  };

  const afterCommit = (): void => {
    closeGoneKeyedRows(core, keyedRoutes);
    const shown = shownTilesets();
    const now = host.clock.now();
    for (const id of shown.keys()) {
      const row = rowOf(id);
      if (row !== null && !shownBefore.has(id)) {
        rowStore(id).set({ ...row, layout: { ...row.layout, lastShown: now } });
        persist();
      }
    }
    if (host.tileFocus !== undefined) {
      for (const id of shownBefore) {
        if (!shown.has(id)) {
          host.tileFocus(id, null);
        }
      }
    }
    const previous = shownBefore;
    shownBefore = new Set(shown.keys());
    const [latest] = [...shown.keys()]
      .filter((id) => rowOf(id) !== null)
      .toSorted(
        (a, b) =>
          (rowOf(b)?.layout.lastShown ?? 0) - (rowOf(a)?.layout.lastShown ?? 0)
      );
    focused.set(latest ?? null);
    // A history present brings back tile focus: rows follow it.
    for (const [id, focus] of Object.entries(
      store.getCanonicalSnapshot().tiles
    )) {
      const row = rowOf(id);
      if (row !== null && !sameFocus({ [id]: focusOf(row) }, { [id]: focus })) {
        const restored = restoredFocus(row, focus);
        if (shown.has(id) && previous.has(id)) {
          core.traceFocus(id, row, restored);
        }
        rowStore(id).set(restored);
        memory.notice(id, restored);
        persist();
      }
    }
    if (host.tileFocus !== undefined) {
      for (const id of shown.keys()) {
        if (!previous.has(id)) {
          core.traceFocus(id, null, rowOf(id));
        }
      }
    }
  };

  const { persistence } = host;
  const settled =
    persistence === undefined
      ? Promise.resolve()
      : loadSaved(core, persistence, afterCommit);

  const reader: TilesetReader = {
    focused,
    index,
    row: (id): ReadableStore<TileRow | null> => rowStore(id),
    settled: () => settled,
  };

  return {
    actions,
    afterCommit,
    closeUnavailableTabs: core.closeUnavailableTabs,
    isLive: (link, shown) => {
      const id = routeIdOf(link);
      return (
        id === null ||
        core.isLoading() ||
        rowOf(id) !== null ||
        (shown && isPerKey(entryOf(catalog, link)))
      );
    },
    keep,
    keyLink: (link) => {
      const id = routeIdOf(link);
      return id === null ? link : focusedTileTab(rowOf(id));
    },
    loading: core.isLoading,
    reader,
    redirects,
    rekey: (slot, change, move) => {
      const route = keyedRoutes.get(slot);
      if (route === undefined) {
        move(undefined);
        return;
      }
      const { carried, finish } = rekeyRow(core, route, change);
      move(carried);
      finish();
    },
    routeOpen: (link, options, signal) =>
      routeOpen(core, link, options, signal),
    slots: {
      hide: (slot) => keep.setVisible(slot, false),
      show: (slot) => keep.setVisible(slot, true),
    },
  };
};

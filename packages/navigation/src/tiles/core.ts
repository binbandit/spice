import { createStore } from "@usespice/core";
import type { Store } from "@usespice/core";

import { isOpenable } from "@/availability";
import { BRAND } from "@/brand";
import { recordOf } from "@/catalog/records";
import type { EntryRecord } from "@/catalog/records";
import { slotNames } from "@/catalog/surfaces";
import { detach } from "@/detach";
import type { ResolvedRouteConfig } from "@/entrypoints/tileset-config";
import { locationText, sameLink } from "@/links/link";
import type { Link } from "@/links/link";
import type { HistoryMode } from "@/links/outcomes";
import { entryOf } from "@/runtime/context";
import type { RuntimeContext } from "@/runtime/context";
import { openLink } from "@/runtime/open";
import { topOf } from "@/state/committed";
import type { TileFocus, TilesFocus } from "@/state/types";
import type { TilesHost } from "@/tiles/controller";
import { KeepAlive } from "@/tiles/keep";
import { TileMemory } from "@/tiles/memory";
import {
  activateTab,
  findPane,
  focusedTileTab,
  insertTab,
  listTilePanes,
  removePane,
  removeTab,
  replaceTabs,
  siblingPaneOf,
  splitPane,
  updatePane,
  withoutEmptyPanes,
} from "@/tiles/panes";
import {
  addedTabs,
  departingTabs,
  emptied,
  focusOf,
  isRecord,
  withPanes,
} from "@/tiles/rows";
import type { PaneNode, TileLayout, TileRow } from "@/tiles/types";

export interface WriteOptions {
  readonly history?: HistoryMode;
  readonly signal?: AbortSignal;
  readonly openedTab?: Link;
  readonly onAccept?: (id: string, row: TileRow) => void;
  /** The tabs it adds were open already (in another row, or saved), so they need not be openable anew. */
  readonly moves?: boolean;
}

/** Routes with `rows: "per-key"`: one row per follow key of their slot. */
const isPerKey = (route: EntryRecord | null): boolean =>
  route?.tilesetRoute?.rows === "per-key";

/**
 * The tileset rows behind tileset routes: their stores, the guarded write path every tile action goes through,
 * the closing policies' memory, and persistence.
 */
export const createTilesCore = (
  context: RuntimeContext,
  host: TilesHost,
  rowsChanged: () => void
) => {
  const { catalog, store } = context;
  const rows = new Map<string, Store<TileRow | null>>();
  const index = createStore<readonly string[]>([], {
    name: `${BRAND}.tilesets.index`,
  });
  const focused = createStore<string | null>(null, {
    name: `${BRAND}.tilesets.focused`,
  });
  const memory = new TileMemory();
  const keep = new KeepAlive(
    catalog.surfaces,
    host.clock,
    (slot) => `${BRAND}.keep.${slot}`
  );

  const rowStore = (id: string): Store<TileRow | null> => {
    let row = rows.get(id);
    if (row === undefined) {
      row = createStore<TileRow | null>(null, {
        name: `${BRAND}.tilesets.${id}`,
      });
      rows.set(id, row);
    }
    return row;
  };
  const rowOf = (id: string): TileRow | null => rows.get(id)?.get() ?? null;

  /**
   * Saved rows with tabs that were unavailable at boot, and what is shown of them. Facts may still be on their way
   * then, so nothing shows those tabs, but they stay saved until facts change.
   */
  const withheld = new Map<
    string,
    { readonly saved: TileRow; readonly shown: TileRow | null }
  >();

  /**
   * The row with its withheld tabs: laid out as saved while its panes are untouched, else each back in its pane (a
   * pane that is gone comes back beside the focused one).
   */
  const wholeRow = (id: string): TileRow | null => {
    const row = rowOf(id);
    const held = withheld.get(id);
    if (held === undefined || row === null) {
      return row ?? held?.saved ?? null;
    }
    const { saved, shown } = held;
    if (row.layout.panes === shown?.layout.panes) {
      const focus = row.focus === shown.focus ? saved.focus : row.focus;
      return withPanes(row, saved.layout.panes, focus);
    }
    const known = new Set(
      shown === null
        ? []
        : listTilePanes(shown.layout.panes).flatMap((pane) => pane.tabs)
    );
    let { panes } = row.layout;
    for (const pane of listTilePanes(saved.layout.panes)) {
      const tabs = pane.tabs.filter((tab) => !known.has(tab));
      if (tabs.length > 0 && findPane(panes, pane.id) === null) {
        const back = { ...pane, active: 0, tabs };
        panes = splitPane(panes, row.focus, "right", back);
        continue;
      }
      for (const tab of tabs) {
        const at = pane.tabs.indexOf(tab);
        panes = updatePane(panes, pane.id, (into) =>
          insertTab(into, tab, { activate: false, index: at })
        );
      }
    }
    return withPanes(row, panes);
  };

  const routeIdOf = (link: Link): string | null => {
    const entry = entryOf(catalog, link);
    if (entry?.tileset !== "route" || !isRecord(link.params)) {
      return null;
    }
    const { tilesetId } = link.params;
    return typeof tilesetId === "string" ? tilesetId : null;
  };
  const configOf = (id: string): ResolvedRouteConfig | null => {
    const route = rowOf(id)?.layout.route;
    return route === undefined
      ? null
      : (entryOf(catalog, route)?.tilesetRoute ?? null);
  };
  /** The tileset route at a tab's mount point: same slot, same parent entrypoint. */
  const routeEntryFor = (tab: EntryRecord): EntryRecord | null => {
    const route = catalog.entrypoints.find(
      (entry) =>
        entry.tileset === "route" &&
        entry.surface === tab.surface &&
        entry.path.at(-2) === tab.path.at(-2)
    );
    return route === undefined ? null : recordOf(route);
  };
  const routeOfRow = (row: TileRow): EntryRecord | null => {
    const { route } = row.layout;
    return route === undefined ? null : entryOf(catalog, route);
  };
  /** The row of per-key route `routeId` that belongs to `key`. */
  const keyedRowOf = (routeId: string, key: string): string | null =>
    index.get().find((id) => {
      const row = rowOf(id);
      return (
        row?.layout.route?.entrypointId === routeId && row.layout.key === key
      );
    }) ?? null;
  /** The key a following slot files its content under right now. */
  const followKeyOf = (slot: string): string | null =>
    store.getCanonicalSnapshot().followKeys[slot] ?? null;
  const canOpen = (link: Link): boolean => isOpenable(context.gate.of(link));
  const canBeTab = (link: Link): EntryRecord | null => {
    const entry = entryOf(catalog, link);
    return entry?.tileset === true && canOpen(link) ? entry : null;
  };

  /** Tileset ids shown in a slot right now, with the slot showing each. */
  const shownTilesets = (): ReadonlyMap<string, string> => {
    const { surfaces } = store.getCanonicalSnapshot();
    const shown = new Map<string, string>();
    for (const slot of slotNames(catalog.surfaces)) {
      const top = topOf(surfaces[slot]?.committed ?? null);
      const id = top === null ? null : routeIdOf(top);
      if (id !== null && !shown.has(id)) {
        shown.set(id, slot);
      }
    }
    return shown;
  };

  // ---- persistence

  let loading = host.persistence !== undefined;
  const finishLoading = () => {
    loading = false;
  };
  let saveQueued = false;
  const layouts = (): readonly TileLayout[] =>
    [...new Set([...index.get(), ...withheld.keys()])].flatMap((id) => {
      const row = wholeRow(id);
      return row === null ? [] : [{ ...row.layout, focus: row.focus }];
    });
  const persist = (): void => {
    const { persistence } = host;
    if (persistence === undefined || loading || saveQueued) {
      return;
    }
    saveQueued = true;
    queueMicrotask(() => {
      saveQueued = false;
      try {
        persistence.save(layouts());
      } catch (error) {
        persistence.onSaveError?.(error);
      }
    });
  };

  // ---- writes

  /** The focus of every tileset whose route records tab focus in history (while shown, for `tab: "shown"`). */
  const historyFocus = (): TilesFocus => {
    const shown = shownTilesets();
    const focus: Record<string, TileFocus> = {};
    for (const id of index.get()) {
      const row = rowOf(id);
      const config = configOf(id);
      if (
        row !== null &&
        config?.history === "tab" &&
        (config.historyRows === "live" || shown.has(id))
      ) {
        focus[id] = focusOf(row);
      }
    }
    return focus;
  };

  const recordFocus = (id: string, history: HistoryMode = "replace"): void => {
    const recordsTabs =
      configOf(id)?.history === "tab" && shownTilesets().has(id);
    store.dispatch({
      history: recordsTabs ? history : "replace",
      kind: "tiles",
      tiles: historyFocus(),
    });
  };

  const removeRow = (id: string): void => {
    if (!withheld.delete(id) && rowOf(id) === null) {
      return;
    }
    rowStore(id).set(null);
    index.set(index.get().filter((known) => known !== id));
    memory.forget(id);
    rowsChanged();
    persist();
  };

  const closeTileset = (id: string): void => {
    const slot = shownTilesets().get(id);
    removeRow(id);
    if (slot !== undefined) {
      store.dispatch({ history: "replace", kind: "close", surface: slot });
      context.afterCommit();
    }
  };

  /** A row below its route's `minPanes` closes the route: the focused tab takes the slot instead. */
  const closeBelowMinimum = (id: string, row: TileRow): void => {
    const minimum = configOf(id)?.minPanes ?? 1;
    // Withheld tabs may bring its other panes back.
    if (withheld.has(id) || listTilePanes(row.layout.panes).length >= minimum) {
      return;
    }
    const slot = shownTilesets().get(id);
    const tab =
      focusedTileTab(row) ??
      listTilePanes(row.layout.panes).flatMap((pane) => pane.tabs)[0];
    removeRow(id);
    if (slot === undefined) {
      return;
    }
    if (tab === undefined) {
      store.dispatch({ history: "replace", kind: "close", surface: slot });
      context.afterCommit();
      return;
    }
    detach(
      openLink(context, tab, {
        cause: "open",
        command: "local",
        disposition: "here",
        history: "replace",
        hops: 0,
      })
    );
  };

  const traceFocus = (
    id: string,
    previous: TileRow | null,
    next: TileRow | null
  ) => {
    if (host.tileFocus === undefined) {
      return;
    }
    const link = focusedTileTab(next);
    if (sameLink(focusedTileTab(previous), link)) {
      return;
    }
    const text = locationText(link);
    if (link === null || text === null) {
      host.tileFocus(id, null);
      return;
    }
    const existed =
      previous !== null &&
      listTilePanes(previous.layout.panes).some((pane) =>
        pane.tabs.some((tab) => sameLink(tab, link))
      );
    host.tileFocus(id, {
      link: text,
      boundary: `${link.entrypointId}#${text}`,
      kind:
        existed || keep.mounted(link.surface).get().includes(text)
          ? "activate"
          : "open",
    });
  };

  const commitRow = (
    id: string,
    next: TileRow,
    options: WriteOptions
  ): void => {
    if (host.tileFocus !== undefined && shownTilesets().has(id)) {
      traceFocus(id, rowOf(id), next);
    }
    rowStore(id).set(next);
    memory.notice(id, next);
    rowsChanged();
    persist();
    recordFocus(id, options.history);
    closeBelowMinimum(id, next);
    // A loader can navigate synchronously. Publish the accepted row before invoking it.
    if (options.openedTab !== undefined) {
      context.loaders.openTab(options.openedTab);
    }
  };

  const commitChange = (
    id: string,
    current: TileRow,
    result: TileRow | null,
    options: WriteOptions = {}
  ): boolean => {
    if (
      rowOf(id) !== current ||
      result === current ||
      options.signal?.aborted === true ||
      (result !== null &&
        options.moves !== true &&
        !addedTabs(current, result).every(canOpen))
    ) {
      return false;
    }
    options.onAccept?.(id, current);
    if (result === null && isPerKey(routeOfRow(current))) {
      // A per-key row stays while its key has no tab: it keeps one empty pane.
      commitRow(id, emptied(current), options);
    } else if (result === null) {
      closeTileset(id);
    } else {
      commitRow(id, result, options);
    }
    return true;
  };

  /** The row without its unavailable tabs (the same object when it has none); null when it closes for want of tabs. */
  const withoutUnavailable = (row: TileRow): TileRow | null => {
    const kept = replaceTabs(row.layout.panes, (tab) =>
      context.gate.of(tab).kind === "unavailable" ? null : tab
    );
    if (kept === row.layout.panes) {
      return row;
    }
    const panes = withoutEmptyPanes(kept);
    if (panes !== null) {
      return withPanes(row, panes);
    }
    return isPerKey(routeOfRow(row)) ? emptied(row) : null;
  };

  /**
   * Closes every tab the facts made unavailable, shown or not, and brings back the withheld ones that are available
   * now. No leave guard is asked: the user did not navigate.
   */
  const applyFacts = (): void => {
    for (const id of new Set([...index.get(), ...withheld.keys()])) {
      const row = rowOf(id);
      const whole = wholeRow(id);
      withheld.delete(id);
      const next = whole === null ? null : withoutUnavailable(whole);
      if (row !== null) {
        commitChange(id, row, next, { moves: true });
      } else if (next === null) {
        persist();
      } else {
        addRow(next.layout, next.focus);
      }
    }
  };

  /** Guard the exact change that was proposed. A later edit must never close a different tab at the same index. */
  const write = async (
    id: string,
    change: (row: TileRow) => TileRow | null,
    options: WriteOptions = {}
  ): Promise<boolean> => {
    const row = rowOf(id);
    if (row === null) {
      return false;
    }
    const next = change(row);
    if (next === row) {
      return false;
    }
    const departure = { after: {}, before: {}, tabs: departingTabs(row, next) };
    if (context.guards.wouldAsk(departure)) {
      const attempt = context.attempts.begin([`tileset:${id}`]);
      try {
        const signal =
          options.signal === undefined
            ? attempt.signal
            : AbortSignal.any([attempt.signal, options.signal]);
        const allowed = await context.guards.allow(() => departure, signal);
        if (!allowed || signal.aborted) {
          return false;
        }
      } finally {
        attempt.end();
      }
    }
    return commitChange(id, row, next, options);
  };

  const remember = (
    id: string,
    pane: PaneNode,
    indices: readonly number[]
  ): void => {
    const max = configOf(id)?.reopen?.max;
    if (max === undefined) {
      return;
    }
    memory.remember(
      id,
      indices.flatMap((at) => {
        const tab = pane.tabs[at];
        return tab === undefined ? [] : [{ index: at, pane: pane.id, tab }];
      }),
      max
    );
  };

  /** The row with tab `at` of `paneId` closed; an emptied pane goes too while the row has others. */
  const withoutTab = (
    id: string,
    row: TileRow,
    paneId: string,
    at: number,
    successor: ResolvedRouteConfig["close"] | number
  ): TileRow => {
    const pane = findPane(row.layout.panes, paneId);
    if (pane === null || pane.tabs[at] === undefined) {
      return row;
    }
    const neighbour = Math.min(at, pane.tabs.length - 2);
    let next = neighbour;
    if (typeof successor === "number") {
      next =
        Number.isInteger(successor) &&
        successor >= 0 &&
        successor < pane.tabs.length - 1
          ? successor
          : neighbour;
    } else if (successor === "recent") {
      next = memory.recentIn(id, pane, at) ?? neighbour;
    }
    const closed = removeTab(pane, at, next);
    if (
      closed.tabs.length === 0 &&
      listTilePanes(row.layout.panes).length > 1
    ) {
      return withoutPane(id, row, paneId, successor) ?? row;
    }
    const updated = withPanes(
      row,
      updatePane(row.layout.panes, paneId, () => closed)
    );
    return successor === "row-recent" && row.focus === paneId
      ? toRowRecent(id, updated)
      : updated;
  };

  /** The row focused on its most recently focused pane and tab that it still has. */
  const toRowRecent = (id: string, row: TileRow): TileRow => {
    const recent = memory.rowRecent(id, row);
    return recent === null
      ? row
      : withPanes(
          row,
          updatePane(row.layout.panes, recent.pane, (target) =>
            activateTab(target, recent.index)
          ),
          recent.pane
        );
  };

  /**
   * The row without pane `paneId`, null when it was the last. Closing the focused pane focuses the pane beside it
   * (`close: row-recent`: the one focused most recently).
   */
  const withoutPane = (
    id: string,
    row: TileRow,
    paneId: string,
    successor: ResolvedRouteConfig["close"] | number
  ): TileRow | null => {
    const panes = removePane(row.layout.panes, paneId);
    if (panes === null) {
      return null;
    }
    if (row.focus !== paneId) {
      return withPanes(row, panes);
    }
    const without = withPanes(
      row,
      panes,
      siblingPaneOf(row.layout.panes, paneId) ?? row.focus
    );
    return successor === "row-recent" ? toRowRecent(id, without) : without;
  };

  const enforceMaxRows = (route: EntryRecord, spare: string): void => {
    const max = route.tilesetRoute?.maxRows ?? null;
    if (max === null) {
      return;
    }
    const shown = shownTilesets();
    const ofRoute = index
      .get()
      .filter((id) => {
        const link = rowOf(id)?.layout.route;
        return link !== undefined && link.entrypointId === route.id;
      })
      .toSorted(
        (a, b) =>
          (rowOf(a)?.layout.lastShown ?? 0) - (rowOf(b)?.layout.lastShown ?? 0)
      );
    let over = ofRoute.length - max;
    for (const id of ofRoute) {
      if (over <= 0) {
        break;
      }
      if (id !== spare && !shown.has(id)) {
        removeRow(id);
        over -= 1;
      }
    }
  };

  const addRow = (layout: TileLayout, focus: string): void => {
    const row: TileRow = withPanes({ focus, layout }, layout.panes, focus);
    rowStore(layout.id).set(row);
    if (!index.get().includes(layout.id)) {
      index.set([...index.get(), layout.id]);
    }
    memory.notice(layout.id, row);
    persist();
  };

  /** Adds a saved row, withholding its unavailable tabs. */
  const restoreRow = (layout: TileLayout): void => {
    const [first] = listTilePanes(layout.panes);
    if (rowOf(layout.id) !== null || first === undefined) {
      return;
    }
    const saved = { focus: layout.focus ?? first.id, layout };
    const shown = withoutUnavailable(saved);
    if (shown !== saved) {
      withheld.set(layout.id, { saved, shown });
    }
    if (shown !== null) {
      addRow(shown.layout, shown.focus);
    }
  };

  const openRoute = (route: Link): void => {
    detach(host.open(route));
  };

  return {
    catalog,
    context,
    host,
    isLoading: () => loading,
    addRow,
    applyFacts,
    canBeTab,
    canOpen,
    closeTileset,
    commitChange,
    configOf,
    enforceMaxRows,
    finishLoading,
    focused,
    followKeyOf,
    isPerKey,
    keyedRowOf,
    historyFocus,
    index,
    keep,
    layouts,
    memory,
    openRoute,
    persist,
    remember,
    removeRow,
    restoreRow,
    hasRow: (id: string) => rowOf(id) !== null || withheld.has(id),
    routeEntryFor,
    routeIdOf,
    rowOf,
    rowStore,
    shownTilesets,
    store,
    traceFocus,
    withoutPane,
    withoutTab,
    write,
  };
};

export type TilesCore = ReturnType<typeof createTilesCore>;

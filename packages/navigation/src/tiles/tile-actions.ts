import type { TilesCore, WriteOptions } from "@/tiles/core";
import {
  activateTab,
  findPane,
  insertTab,
  movePane,
  nextPaneId,
  pinTab,
  removeTab,
  resizeSplit,
  splitPane,
  swapPanes,
  tabIndex,
  updatePane,
} from "@/tiles/panes";
import { restoredFocus, sideOf, withPanes } from "@/tiles/rows";
import type { PaneNode, TileActions, TileRow } from "@/tiles/types";

export const activateInRow = (row: TileRow, paneId: string, at: number) =>
  withPanes(
    row,
    updatePane(row.layout.panes, paneId, (pane) => activateTab(pane, at)),
    paneId
  );

export const splitInRow = (
  row: TileRow,
  direction: "row" | "column",
  options: NonNullable<Parameters<TileActions["split"]>[1]>
): TileRow => {
  const sourceId = options.paneId ?? row.focus;
  const source = findPane(row.layout.panes, sourceId);
  if (source === null) {
    return row;
  }
  const moving = options.with;
  let { panes } = row.layout;
  if (moving !== undefined) {
    const at = tabIndex(source, moving);
    if (at !== -1) {
      panes = updatePane(panes, sourceId, (pane) =>
        removeTab(pane, at, Math.min(at, pane.tabs.length - 2))
      );
    }
  }
  const tabs = [options.tab, moving].filter((tab) => tab !== undefined);
  const inserted: PaneNode = {
    active: 0,
    id: options.newPaneId ?? nextPaneId(panes),
    kind: "pane",
    tabs,
    window: source.window,
  };
  const split = splitPane(
    panes,
    sourceId,
    options.side ?? sideOf(direction),
    inserted
  );
  return withPanes(
    row,
    split,
    options.focus === false ? row.focus : inserted.id
  );
};

/** Tile actions over the tileset `resolve` names when called (the focused one, a fixed id, a slot's). */
export const scopedTileActions = (
  core: TilesCore,
  resolve: () => string | null
): TileActions => {
  const { configOf, remember, withoutPane, withoutTab, write } = core;
  const on = (
    change: (id: string, row: TileRow) => TileRow | null,
    options?: WriteOptions
  ) => {
    const id = resolve();
    if (id !== null) {
      void write(id, (row) => change(id, row), options);
    }
  };
  const closeOptions = (
    paneId: string,
    options: {
      readonly history?: WriteOptions["history"];
      readonly remember?: boolean;
    },
    index?: number
  ): WriteOptions => ({
    ...(options.history === undefined ? {} : { history: options.history }),
    onAccept: (id, row) => {
      const pane = findPane(row.layout.panes, paneId);
      if (pane !== null && options.remember !== false) {
        remember(
          id,
          pane,
          index === undefined ? pane.tabs.map((_tab, at) => at) : [index]
        );
      }
    },
  });
  return {
    activateTab: (paneId, at, options) =>
      on((_id, row) => activateInRow(row, paneId, at), options),
    closePane: (paneId, options = {}) =>
      on(
        (id, row) =>
          findPane(row.layout.panes, paneId) === null
            ? row
            : withoutPane(id, row, paneId, configOf(id)?.close ?? "neighbour"),
        closeOptions(paneId, options)
      ),
    closeTab: (paneId, at, options = {}) =>
      on(
        (id, row) =>
          withoutTab(
            id,
            row,
            paneId,
            at,
            options.successor ?? configOf(id)?.close ?? "neighbour"
          ),
        closeOptions(paneId, options, at)
      ),
    focusPane: (paneId, options) =>
      on(
        (_id, row) =>
          findPane(row.layout.panes, paneId) === null || row.focus === paneId
            ? row
            : { ...row, focus: paneId },
        options
      ),
    movePane: (paneId, toPaneId, side, options) =>
      on((_id, row) => {
        const panes = movePane(row.layout.panes, paneId, toPaneId, side);
        return panes === row.layout.panes ? row : withPanes(row, panes);
      }, options),
    moveTab: (from, toPaneId, options = {}) =>
      on((id, row) => {
        const source = findPane(row.layout.panes, from.paneId);
        const tab = source?.tabs[from.index];
        if (
          source === null ||
          tab === undefined ||
          findPane(row.layout.panes, toPaneId) === null
        ) {
          return row;
        }
        const lifted =
          from.paneId === toPaneId
            ? row
            : withoutTab(id, row, from.paneId, from.index, "neighbour");
        const placed = updatePane(lifted.layout.panes, toPaneId, (target) => {
          const at = tabIndex(target, tab);
          const without =
            at === -1 ? target : removeTab(target, at, target.active);
          return insertTab(
            without,
            tab,
            options.index === undefined ? {} : { index: options.index }
          );
        });
        return withPanes(lifted, placed, toPaneId);
      }, options),
    openInPane: (link, paneId, options = {}) =>
      on((_id, row) => {
        if (findPane(row.layout.panes, paneId) === null) {
          return row;
        }
        const activate = options.activate ?? true;
        const panes = updatePane(row.layout.panes, paneId, (pane) =>
          insertTab(pane, link, {
            activate,
            ...(options.index === undefined ? {} : { index: options.index }),
          })
        );
        return withPanes(row, panes, activate ? paneId : row.focus);
      }, options),
    pinTab: (paneId, at) =>
      on((_id, row) =>
        withPanes(
          row,
          updatePane(row.layout.panes, paneId, (pane) => pinTab(pane, at))
        )
      ),
    resizeSplit: (path, ratio) =>
      on((_id, row) => {
        const panes = resizeSplit(row.layout.panes, path, ratio);
        return panes === row.layout.panes ? row : withPanes(row, panes);
      }),
    restoreFocus: (position) => on((_id, row) => restoredFocus(row, position)),
    setPanes: (panes, options = {}) =>
      on(
        (_id, row) => withPanes(row, panes, options.focus ?? row.focus),
        options
      ),
    split: (direction, options = {}) =>
      on((_id, row) => splitInRow(row, direction, options), options),
    swapPanes: (a, b) =>
      on((_id, row) => {
        const panes = swapPanes(row.layout.panes, a, b);
        return panes === row.layout.panes ? row : withPanes(row, panes);
      }),
  };
};

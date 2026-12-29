import type { ResolvedRouteConfig } from "@/entrypoints/tileset-config";
import type { Link } from "@/links/link";
import type { NavOutcome } from "@/runtime/context";
import { topOf } from "@/state/committed";
import type { TilesCore } from "@/tiles/core";
import { keyedOpen, keyedRouteOpen } from "@/tiles/keyed";
import {
  findPane,
  insertTab,
  listTilePanes,
  tabIndex,
  updatePane,
} from "@/tiles/panes";
import { withPanes } from "@/tiles/rows";
import { activateInRow, splitInRow } from "@/tiles/tile-actions";
import type { OpenOptions, TileRow } from "@/tiles/types";

interface ShownTileset {
  readonly id: string;
  readonly row: TileRow;
  readonly config: ResolvedRouteConfig;
}

/** The tileset the link's slot shows, when the link is a tab that joins it. */
const joinedTileset = (core: TilesCore, link: Link): ShownTileset | null => {
  const tab = core.canBeTab(link);
  const top = topOf(
    core.store.getCanonicalSnapshot().surfaces[link.surface]?.committed ?? null
  );
  if (tab === null || top === null) {
    return null;
  }
  const id = core.routeIdOf(top);
  const row = id === null ? null : core.rowOf(id);
  const config = id === null ? null : core.configOf(id);
  const joins =
    config !== null &&
    config.join !== "never" &&
    core.routeEntryFor(tab)?.id === top.entrypointId;
  return id !== null && row !== null && config !== null && joins
    ? { config, id, row }
    : null;
};

/** The pane an open lands in: the one it names, else the focused one. */
const paneFor = (options: OpenOptions, row: TileRow): string =>
  options.pane === undefined ||
  options.pane === "focused" ||
  options.pane === "replace"
    ? row.focus
    : options.pane;

/** A row with the active tab of `paneId` replaced by `link`. */
const replacingActive =
  (paneId: string, link: Link) =>
  (current: TileRow): TileRow => {
    const pane = findPane(current.layout.panes, paneId);
    if (pane === null || pane.tabs.length === 0) {
      return current;
    }
    return withPanes(
      current,
      updatePane(current.layout.panes, paneId, (found) => ({
        ...found,
        tabs: found.tabs.with(found.active, link),
      })),
      paneId
    );
  };

/** A row with `link` added to `paneId` (or put in place of its preview of that class). */
const adding =
  (paneId: string, link: Link, options: OpenOptions) =>
  (current: TileRow): TileRow =>
    findPane(current.layout.panes, paneId) === null
      ? current
      : withPanes(
          current,
          updatePane(current.layout.panes, paneId, (pane) =>
            insertTab(pane, link, {
              activate: options.activate ?? true,
              ...(options.index === undefined ? {} : { index: options.index }),
              ...(options.preview === undefined
                ? {}
                : { preview: options.preview }),
            })
          ),
          paneId
        );

/**
 * Puts a tab into a shown tileset: a new pane (`pane: "new"`, `disposition: "side"`), the pane already holding it
 * (`reveal`), the active tab replaced (`pane: "replace"`), or a tab in the target pane.
 */
const placeTab = (
  core: TilesCore,
  shown: ShownTileset,
  link: Link,
  options: OpenOptions,
  signal: AbortSignal
): Promise<boolean> => {
  const { config, id, row } = shown;
  const writeOptions = {
    ...(options.history === undefined ? {} : { history: options.history }),
    signal,
  };
  if (options.pane === "new" || options.disposition === "side") {
    return core.write(
      id,
      (current) =>
        splitInRow(current, "row", {
          side: options.side ?? "right",
          tab: link,
        }),
      writeOptions
    );
  }
  const reveals = options.reveal === "existing" || config.reveal === "existing";
  const holder = reveals
    ? listTilePanes(row.layout.panes).find(
        (pane) => tabIndex(pane, link) !== -1
      )
    : undefined;
  if (holder !== undefined) {
    return core.write(
      id,
      (current) => activateInRow(current, holder.id, tabIndex(holder, link)),
      writeOptions
    );
  }
  const target = paneFor(options, row);
  return core.write(
    id,
    options.pane === "replace"
      ? replacingActive(target, link)
      : adding(target, link, options),
    writeOptions
  );
};

/**
 * Routes an open into tiles: a tab of a per-key route lands in its key's row, a bare per-key route resolves to
 * the current key's row, and a tab joins the tileset its slot shows. Null when the open is no tile write, so it
 * continues through the slot loader and commit instead.
 */
export const routeOpen = (
  core: TilesCore,
  link: Link,
  options: OpenOptions,
  signal: AbortSignal
): Promise<NavOutcome> | null => {
  const keyed =
    keyedOpen(core, link, options, signal) ??
    keyedRouteOpen(core, link, options);
  if (keyed !== null) {
    return keyed;
  }
  const shown = joinedTileset(core, link);
  if (shown === null) {
    return null;
  }
  // The tab needs it from now on, so a hover that ends does not abort it.
  core.context.loaders.start(link, "open")?.own();
  return placeTab(core, shown, link, options, signal).then((written) =>
    written ? "presented" : "dropped"
  );
};

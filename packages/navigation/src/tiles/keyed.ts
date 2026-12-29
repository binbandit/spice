import type { Catalog } from "@/catalog/catalog";
import { recordOf } from "@/catalog/records";
import type { EntryRecord } from "@/catalog/records";
import { followersOf } from "@/catalog/surfaces";
import type { Link } from "@/links/link";
import { sameLink } from "@/links/link";
import type { NavOutcome } from "@/runtime/context";
import { entryOf } from "@/runtime/context";
import { topOf } from "@/state/committed";
import type { Committed } from "@/state/committed";
import type { TilesCore } from "@/tiles/core";
import { findPane, insertTab, listTilePanes, updatePane } from "@/tiles/panes";
import { freshId, isRecord, routeLinkFor, withPanes } from "@/tiles/rows";
import type { OpenOptions, TileRow } from "@/tiles/types";

// Per-key rows: a route with `rows: "per-key"` sits on a following slot and keeps one row per follow key, so the
// slot shows the row of whatever the slot it follows shows (a tileset per chat, say).

const presented: Promise<NavOutcome> = Promise.resolve("presented");

const ignore = (): undefined => undefined;

/**
 * The per-key route of each slot. A per-key route needs a following slot (its rows are keyed by the follow key),
 * and a slot holds at most one.
 */
export const perKeyRoutes = (
  catalog: Catalog
): ReadonlyMap<string, EntryRecord> => {
  const followers = new Set(
    followersOf(catalog.surfaces).map(([slot]) => slot)
  );
  const routes = new Map<string, EntryRecord>();
  for (const entry of catalog.entrypoints) {
    const record = recordOf(entry);
    if (record.tilesetRoute?.rows !== "per-key") {
      continue;
    }
    if (!followers.has(record.surface)) {
      throw new TypeError(
        `Tileset route "${record.id}" declares rows: "per-key" on slot "${record.surface}", which follows no slot; declare the slot with declareSurfaces({ … }, { follow })`
      );
    }
    const other = routes.get(record.surface);
    if (other !== undefined) {
      throw new TypeError(
        `Slot "${record.surface}" holds two per-key tileset routes, "${other.id}" and "${record.id}"; a followed slot holds at most one`
      );
    }
    routes.set(record.surface, record);
  }
  return routes;
};

/** The row for `key`, made on first use (holding `tabs`); its id. */
const rowForKey = (
  core: TilesCore,
  route: EntryRecord,
  key: string,
  tabs: readonly Link[]
): string => {
  const known = core.keyedRowOf(route.id, key);
  if (known !== null) {
    return known;
  }
  const [seed] = tabs;
  const id = freshId((candidate) => core.rowOf(candidate) !== null);
  const routeLink =
    seed === undefined
      ? route.handle.link({ tilesetId: id })
      : routeLinkFor(route, seed, id);
  core.addRow(
    {
      id,
      key,
      name: key,
      panes: { active: 0, id: "p1", kind: "pane", tabs, window: "main" },
      route: routeLink,
    },
    "p1"
  );
  return id;
};

/** Shows the row in its slot when it belongs to the key the slot follows right now. */
const showWhenCurrent = (
  core: TilesCore,
  route: EntryRecord,
  key: string,
  id: string,
  options: OpenOptions
): Promise<NavOutcome> => {
  const routeLink = core.rowOf(id)?.layout.route;
  if (routeLink === undefined || key !== core.followKeyOf(route.surface)) {
    return presented;
  }
  const shown = topOf(
    core.store.getCanonicalSnapshot().surfaces[route.surface]?.committed ?? null
  );
  if (sameLink(shown, routeLink)) {
    return presented;
  }
  return core.host.open(
    routeLink,
    options.history === undefined ? {} : { history: options.history }
  );
};

/** A tab of a per-key route: it lands in the row of `options.key`, or of the key its slot follows now. */
export const keyedOpen = (
  core: TilesCore,
  link: Link,
  options: OpenOptions,
  signal: AbortSignal
): Promise<NavOutcome> | null => {
  const tab = core.canBeTab(link);
  const route = tab === null ? null : core.routeEntryFor(tab);
  if (route === null || !core.isPerKey(route)) {
    return null;
  }
  const key = options.key ?? core.followKeyOf(route.surface);
  if (key === null) {
    return null;
  }
  // The tab needs it from now on, so a hover that ends does not abort it.
  core.context.loaders.start(link, "open")?.own();
  const known = core.keyedRowOf(route.id, key);
  const id = known ?? rowForKey(core, route, key, [link]);
  if (known !== null) {
    return core
      .write(
        id,
        (current) =>
          withPanes(
            current,
            updatePane(current.layout.panes, current.focus, (pane) =>
              insertTab(pane, link, {
                activate: options.activate ?? true,
                ...(options.index === undefined
                  ? {}
                  : { index: options.index }),
                ...(options.preview === undefined
                  ? {}
                  : { preview: options.preview }),
              })
            )
          ),
        {
          ...(options.history === undefined
            ? {}
            : { history: options.history }),
          signal,
        }
      )
      .then((written) =>
        written && !signal.aborted
          ? showWhenCurrent(core, route, key, id, options)
          : "dropped"
      );
  }
  return showWhenCurrent(core, route, key, id, options);
};

/** A per-key route link that names no tileset: it opens the row of the key its slot follows now. */
export const keyedRouteOpen = (
  core: TilesCore,
  link: Link,
  options: OpenOptions
): Promise<NavOutcome> | null => {
  const route = entryOf(core.catalog, link);
  const named =
    isRecord(link.params) && typeof link.params.tilesetId === "string";
  if (route === null || named || !core.isPerKey(route)) {
    return null;
  }
  const key = core.followKeyOf(route.surface);
  return key === null
    ? Promise.resolve("dropped")
    : showWhenCurrent(
        core,
        route,
        key,
        rowForKey(core, route, key, []),
        options
      );
};

/** The row `from` holds, with every tab of `into` that it lacks added to its focused pane, inactive. */
const merged = (into: TileRow, from: TileRow): TileRow => {
  let { panes } = into.layout;
  const target = findPane(panes, into.focus)?.id ?? listTilePanes(panes)[0]?.id;
  if (target === undefined) {
    return into;
  }
  for (const pane of listTilePanes(from.layout.panes)) {
    for (const tab of pane.tabs) {
      panes = updatePane(panes, target, (found) =>
        insertTab(found, tab, { activate: false })
      );
    }
  }
  return panes === into.layout.panes
    ? into
    : withPanes(into, panes, into.focus);
};

/**
 * Moves the per-key row of `from` to `to` (a draft that became real keeps its tiles). When `to` has a row too,
 * `from`'s tabs join it and `from`'s row closes. Returns what the follow memory of `to` should hold when the
 * memory of `from` showed the closing row: the surviving row's route.
 */
export const rekeyRow = (
  core: TilesCore,
  route: EntryRecord,
  change: { readonly from: string; readonly to: string }
): { readonly carried: Committed | undefined; readonly finish: () => void } => {
  const nothing = { carried: undefined, finish: ignore };
  const fromId = core.keyedRowOf(route.id, change.from);
  const fromRow = fromId === null ? null : core.rowOf(fromId);
  if (fromId === null || fromRow === null || change.from === change.to) {
    return nothing;
  }
  const toId = core.keyedRowOf(route.id, change.to);
  const toRow = toId === null ? null : core.rowOf(toId);
  if (toId === null || toRow === null) {
    core.rowStore(fromId).set({
      ...fromRow,
      layout: { ...fromRow.layout, key: change.to },
    });
    core.persist();
    return nothing;
  }
  void core.write(toId, (current) => merged(current, fromRow));
  const remembered = core.store
    .getCanonicalSnapshot()
    .follow[route.surface]?.find(([key]) => key === change.from)?.[1];
  const shownTop = remembered === undefined ? null : topOf(remembered);
  const carried =
    shownTop !== null && core.routeIdOf(shownTop) === fromId
      ? (toRow.layout.route ?? null)
      : undefined;
  return { carried, finish: () => core.closeTileset(fromId) };
};

/** A slot showing a per-key route whose row is gone closes (its key lost its row). */
export const closeGoneKeyedRows = (
  core: TilesCore,
  routes: ReadonlyMap<string, EntryRecord>
): void => {
  if (core.isLoading()) {
    return;
  }
  const { surfaces } = core.store.getCanonicalSnapshot();
  for (const [slot, route] of routes) {
    const shown = topOf(surfaces[slot]?.committed ?? null);
    const id = shown === null ? null : core.routeIdOf(shown);
    if (
      shown?.entrypointId === route.id &&
      (id === null || core.rowOf(id) === null)
    ) {
      core.store.dispatch({ history: "replace", kind: "close", surface: slot });
    }
  }
};

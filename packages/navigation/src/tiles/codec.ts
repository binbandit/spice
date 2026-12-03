import type { Catalog } from "@/catalog/catalog";
import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import { parseLocation } from "@/links/location";
import type { ParseFailure } from "@/links/location";
import { LOCATION_FORMAT } from "@/state/history-codec";
import { findPane } from "@/tiles/panes";
import type { PaneNode, Panes, TileLayout } from "@/tiles/types";

export const TILESET_CODEC_VERSION = 1;

type EncodedPanes =
  | {
      readonly kind: "split";
      readonly direction: "row" | "column";
      readonly ratio?: number;
      readonly children: readonly [EncodedPanes, EncodedPanes];
    }
  | {
      readonly kind: "pane";
      readonly id: string;
      readonly window: string;
      readonly tabs: readonly string[];
      readonly active: number;
      readonly previews?: Readonly<Record<string, string>>;
    };

export interface EncodedTileSet {
  readonly version: typeof TILESET_CODEC_VERSION;
  readonly location: typeof LOCATION_FORMAT;
  readonly id: string;
  readonly name: string;
  readonly panes: EncodedPanes;
  readonly route?: string;
  readonly focus?: string;
  readonly lastShown?: number;
  readonly key?: string;
}

type PaneReason =
  | "not-a-record"
  | "kind"
  | "direction"
  | "ratio"
  | "children"
  | "id"
  | "duplicate-id"
  | "window"
  | "tabs"
  | "active";

export type TileDrop =
  | {
      readonly kind: "payload";
      readonly reason: "not-a-record" | "version" | "id" | "name";
    }
  | {
      readonly kind: "pane";
      readonly path: readonly number[];
      readonly reason: PaneReason;
    }
  | {
      readonly kind: "tab";
      readonly pane: string;
      readonly position: number;
      readonly reason: ParseFailure | "not-a-tab";
      readonly value: unknown;
    }
  | { readonly kind: "preview"; readonly pane: string; readonly value: unknown }
  | {
      readonly kind: "route";
      readonly reason: ParseFailure | "not-a-route" | "tileset-id";
      readonly value: unknown;
    }
  | { readonly kind: "focus"; readonly value: unknown }
  | { readonly kind: "last-shown"; readonly value: unknown }
  | { readonly kind: "key"; readonly value: unknown };

export interface ParsedTileSet {
  readonly layout: TileLayout | null;
  readonly dropped: readonly TileDrop[];
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const encodePanes = (panes: Panes): EncodedPanes => {
  if (panes.kind === "split") {
    return {
      children: [
        encodePanes(panes.children[0]),
        encodePanes(panes.children[1]),
      ],
      direction: panes.direction,
      kind: "split",
      ...(panes.ratio === undefined ? {} : { ratio: panes.ratio }),
    };
  }
  const texts = panes.tabs.flatMap((tab) => {
    const text = locationText(tab);
    return text === null ? [] : [text];
  });
  return {
    active: Math.min(panes.active, Math.max(0, texts.length - 1)),
    id: panes.id,
    kind: "pane",
    tabs: texts,
    window: panes.window,
    ...(panes.previews === undefined ? {} : { previews: panes.previews }),
  };
};

/** A layout as versioned JSON: tabs and the route as location texts (tabs without one are left out). */
export const encodeTileSet = (layout: TileLayout): EncodedTileSet => {
  const route = layout.route === undefined ? null : locationText(layout.route);
  return {
    id: layout.id,
    location: LOCATION_FORMAT,
    name: layout.name,
    panes: encodePanes(layout.panes),
    version: TILESET_CODEC_VERSION,
    ...(route === null ? {} : { route }),
    ...(layout.focus === undefined ? {} : { focus: layout.focus }),
    ...(layout.lastShown === undefined ? {} : { lastShown: layout.lastShown }),
    ...(layout.key === undefined ? {} : { key: layout.key }),
  };
};

/** A structural problem anywhere in the tree drops the whole payload; bad tabs only drop themselves. */
type Parsed<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly drop: TileDrop };

const broken = (
  path: readonly number[],
  reason: PaneReason
): Parsed<never> => ({
  drop: { kind: "pane", path, reason },
  ok: false,
});

const parseTabs = (
  catalog: Catalog,
  id: string,
  raw: readonly unknown[],
  active: number,
  dropped: TileDrop[]
): { readonly tabs: readonly Link[]; readonly active: number } => {
  const tabs: Link[] = [];
  let kept = active;
  for (const [position, value] of raw.entries()) {
    const parsed = parseLocation(catalog, value);
    let reason: ParseFailure | "not-a-tab" | null = null;
    if (!parsed.ok) {
      ({ reason } = parsed);
    } else if (
      catalog.entrypointsById[parsed.link.entrypointId]?.tileset !== true
    ) {
      reason = "not-a-tab";
    }
    if (parsed.ok && reason === null) {
      tabs.push(parsed.link);
    } else {
      dropped.push({
        kind: "tab",
        pane: id,
        position,
        reason: reason ?? "grammar",
        value,
      });
      // The active tab keeps its place among the survivors.
      if (position < active) {
        kept -= 1;
      }
    }
  }
  return {
    active: Math.min(Math.max(kept, 0), Math.max(0, tabs.length - 1)),
    tabs,
  };
};

const parsePreviews = (
  raw: unknown,
  pane: string,
  tabs: readonly Link[],
  dropped: TileDrop[]
): Readonly<Record<string, string>> | undefined => {
  if (raw === undefined) {
    return undefined;
  }
  const texts = new Set(tabs.map((tab) => locationText(tab)));
  if (!isRecord(raw)) {
    dropped.push({ kind: "preview", pane, value: raw });
    return undefined;
  }
  const kept: [string, string][] = [];
  for (const [previewClass, text] of Object.entries(raw)) {
    if (typeof text === "string" && texts.has(text)) {
      kept.push([previewClass, text]);
    } else {
      dropped.push({ kind: "preview", pane, value: text });
    }
  }
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
};

const parsePane = (
  catalog: Catalog,
  raw: Readonly<Record<string, unknown>>,
  path: readonly number[],
  ids: Set<string>,
  dropped: TileDrop[]
): Parsed<PaneNode> => {
  const { active, id, previews, tabs, window } = raw;
  if (typeof id !== "string" || id.length === 0) {
    return broken(path, "id");
  }
  if (ids.has(id)) {
    return broken(path, "duplicate-id");
  }
  ids.add(id);
  if (typeof window !== "string") {
    return broken(path, "window");
  }
  if (!Array.isArray(tabs)) {
    return broken(path, "tabs");
  }
  if (typeof active !== "number" || !Number.isInteger(active) || active < 0) {
    return broken(path, "active");
  }
  const parsed = parseTabs(catalog, id, tabs, active, dropped);
  const kept = parsePreviews(previews, id, parsed.tabs, dropped);
  return {
    ok: true,
    value: {
      active: parsed.active,
      id,
      kind: "pane",
      tabs: parsed.tabs,
      window,
      ...(kept === undefined ? {} : { previews: kept }),
    },
  };
};

const parsePanes = (
  catalog: Catalog,
  raw: unknown,
  path: readonly number[],
  ids: Set<string>,
  dropped: TileDrop[]
): Parsed<Panes> => {
  if (!isRecord(raw)) {
    return broken(path, "not-a-record");
  }
  if (raw.kind === "pane") {
    return parsePane(catalog, raw, path, ids, dropped);
  }
  if (raw.kind !== "split") {
    return broken(path, "kind");
  }
  const { children, direction, ratio } = raw;
  if (direction !== "row" && direction !== "column") {
    return broken(path, "direction");
  }
  if (
    ratio !== undefined &&
    !(typeof ratio === "number" && ratio > 0 && ratio < 1)
  ) {
    return broken(path, "ratio");
  }
  if (!Array.isArray(children) || children.length !== 2) {
    return broken(path, "children");
  }
  const items: readonly unknown[] = children;
  const first = parsePanes(catalog, items[0], [...path, 0], ids, dropped);
  if (!first.ok) {
    return first;
  }
  const second = parsePanes(catalog, items[1], [...path, 1], ids, dropped);
  if (!second.ok) {
    return second;
  }
  return {
    ok: true,
    value: {
      children: [first.value, second.value],
      direction,
      kind: "split",
      ...(typeof ratio === "number" ? { ratio } : {}),
    },
  };
};

const parseRoute = (
  catalog: Catalog,
  raw: unknown,
  id: string,
  dropped: TileDrop[]
): Link | undefined => {
  if (raw === undefined) {
    return undefined;
  }
  const parsed = parseLocation(catalog, raw);
  if (!parsed.ok) {
    dropped.push({ kind: "route", reason: parsed.reason, value: raw });
    return undefined;
  }
  const { link } = parsed;
  if (catalog.entrypointsById[link.entrypointId]?.tileset !== "route") {
    dropped.push({ kind: "route", reason: "not-a-route", value: raw });
    return undefined;
  }
  if (!isRecord(link.params) || link.params.tilesetId !== id) {
    dropped.push({ kind: "route", reason: "tileset-id", value: raw });
    return undefined;
  }
  return link;
};

/**
 * Reads a saved layout back. It never throws: tabs, previews, the route, focus, lastShown and key that are
 * invalid are dropped one by one; a broken pane tree or payload drops the whole layout.
 */
export const parseTileSet = (catalog: Catalog, raw: unknown): ParsedTileSet => {
  const payload = (
    reason: Extract<TileDrop, { readonly kind: "payload" }>["reason"]
  ): ParsedTileSet => ({
    dropped: [{ kind: "payload", reason }],
    layout: null,
  });
  if (!isRecord(raw)) {
    return payload("not-a-record");
  }
  if (
    raw.version !== TILESET_CODEC_VERSION ||
    raw.location !== LOCATION_FORMAT
  ) {
    return payload("version");
  }
  const { focus, id, key, lastShown, name } = raw;
  if (typeof id !== "string" || id.length === 0) {
    return payload("id");
  }
  if (typeof name !== "string") {
    return payload("name");
  }
  const dropped: TileDrop[] = [];
  const parsed = parsePanes(catalog, raw.panes, [], new Set(), dropped);
  if (!parsed.ok) {
    return { dropped: [parsed.drop], layout: null };
  }
  const panes = parsed.value;
  const route = parseRoute(catalog, raw.route, id, dropped);
  const kept: { focus?: string; lastShown?: number; key?: string } = {};
  if (typeof focus === "string" && findPane(panes, focus) !== null) {
    kept.focus = focus;
  } else if (focus !== undefined) {
    dropped.push({ kind: "focus", value: focus });
  }
  if (typeof lastShown === "number" && Number.isFinite(lastShown)) {
    kept.lastShown = lastShown;
  } else if (lastShown !== undefined) {
    dropped.push({ kind: "last-shown", value: lastShown });
  }
  if (typeof key === "string") {
    kept.key = key;
  } else if (key !== undefined) {
    dropped.push({ kind: "key", value: key });
  }
  return {
    dropped,
    layout: {
      id,
      name,
      panes,
      ...(route === undefined ? {} : { route }),
      ...kept,
    },
  };
};

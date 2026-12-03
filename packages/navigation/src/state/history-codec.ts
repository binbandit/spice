import type { Catalog } from "@/catalog/catalog";
import { hasSlot, slotNames } from "@/catalog/surfaces";
import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import { parseLocation } from "@/links/location";
import type { ParseFailure } from "@/links/location";
import { linksOf } from "@/state/committed";
import type { Committed } from "@/state/committed";
import { createEntry, entryCommitted, historyKey } from "@/state/history";
import type {
  HistoryRecord,
  FollowRows,
  HistoryEntry,
  TileFocus,
  TilesFocus,
} from "@/state/types";

export const HISTORY_CODEC_VERSION = 1;
/** The version of the location-text grammar the links are written in. */
export const LOCATION_FORMAT = 1;

type EncodedCommitted = string | readonly string[] | null;

export interface EncodedHistory {
  readonly version: typeof HISTORY_CODEC_VERSION;
  readonly location: typeof LOCATION_FORMAT;
  readonly index: number;
  readonly entries: readonly Readonly<Record<string, unknown>>[];
  readonly follow?: Readonly<
    Record<string, readonly (readonly [string, EncodedCommitted])[]>
  >;
}

export type HistoryDrop =
  | {
      readonly kind: "payload";
      readonly reason: "not-a-record" | "version" | "entries" | "index";
    }
  | {
      readonly kind: "entry";
      readonly position: number;
      readonly reason: "not-a-record";
    }
  | {
      readonly kind: "link";
      readonly position: number;
      readonly surface: string;
      readonly reason: ParseFailure | "not-a-link";
      readonly value: unknown;
    }
  | {
      readonly kind: "opened-over";
      readonly position: number;
      readonly value: unknown;
    }
  | {
      readonly kind: "tiles";
      readonly position: number;
      readonly value: unknown;
    }
  | {
      readonly kind: "follow";
      readonly surface: string;
      readonly value: unknown;
    };

export interface DecodedHistory {
  readonly history: HistoryRecord | null;
  readonly dropped: readonly HistoryDrop[];
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const encodeCommitted = (committed: Committed): EncodedCommitted => {
  if (committed === null) {
    return null;
  }
  if (Array.isArray(committed)) {
    return linksOf(committed).flatMap((link) => {
      const text = locationText(link);
      return text === null ? [] : [text];
    });
  }
  return locationText(linksOf(committed)[0] ?? null);
};

/** History as versioned JSON: links as location texts, one field per slot. */
export const encodeHistory = (
  catalog: Catalog,
  history: HistoryRecord
): EncodedHistory => {
  const slots = slotNames(catalog.surfaces);
  const entries = history.entries.map((entry) => ({
    ...Object.fromEntries(
      slots.map((slot) => [slot, encodeCommitted(entryCommitted(entry, slot))])
    ),
    ...(entry.openedOver === undefined ? {} : { openedOver: entry.openedOver }),
    ...(entry.tiles === undefined ? {} : { tiles: entry.tiles }),
  }));
  const follow =
    history.follow === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(history.follow).map(([slot, rows]) => [
            slot,
            rows.map(
              ([key, committed]) => [key, encodeCommitted(committed)] as const
            ),
          ])
        );
  return {
    entries,
    index: history.index,
    location: LOCATION_FORMAT,
    version: HISTORY_CODEC_VERSION,
    ...(follow === undefined ? {} : { follow }),
  };
};

type Decoded<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly reason: ParseFailure | "not-a-link";
      readonly value: unknown;
    };

/** A link text for `slot`, re-validated against the catalog; a link of another slot is a `surface` failure. */
const decodeLink = (
  catalog: Catalog,
  slot: string,
  raw: unknown
): Decoded<Link> => {
  const parsed = parseLocation(catalog, raw);
  if (!parsed.ok) {
    return { ok: false, reason: parsed.reason, value: raw };
  }
  return parsed.link.surface === slot
    ? { ok: true, value: parsed.link }
    : { ok: false, reason: "surface", value: raw };
};

const decodeCommitted = (
  catalog: Catalog,
  slot: string,
  raw: unknown
): Decoded<Committed> => {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  const stack = catalog.surfaces[slot] === "stack";
  if (!stack) {
    return decodeLink(catalog, slot, raw);
  }
  const items: readonly unknown[] = Array.isArray(raw) ? raw : [raw];
  const links: Link[] = [];
  for (const item of items) {
    const decoded = decodeLink(catalog, slot, item);
    if (!decoded.ok) {
      return decoded;
    }
    links.push(decoded.value);
  }
  return { ok: true, value: links.length === 0 ? null : Object.freeze(links) };
};

const isFocus = (value: unknown): value is TileFocus =>
  isRecord(value) &&
  typeof value.pane === "string" &&
  (value.tab === null || typeof value.tab === "string") &&
  typeof value.index === "number" &&
  Number.isInteger(value.index) &&
  (value.preview === undefined || typeof value.preview === "string");

const isTilesFocus = (value: unknown): value is TilesFocus =>
  isRecord(value) && Object.values(value).every(isFocus);

const decodeEntry = (
  catalog: Catalog,
  raw: unknown,
  position: number,
  key: string,
  dropped: HistoryDrop[]
): HistoryEntry | null => {
  if (!isRecord(raw)) {
    dropped.push({ kind: "entry", position, reason: "not-a-record" });
    return null;
  }
  const slots: Record<string, Committed> = {};
  for (const slot of slotNames(catalog.surfaces)) {
    const decoded = decodeCommitted(catalog, slot, raw[slot]);
    if (!decoded.ok) {
      // One bad link drops the whole entry: half an entry would show a screen the user never saw.
      dropped.push({
        kind: "link",
        position,
        reason: decoded.reason,
        surface: slot,
        value: decoded.value,
      });
      return null;
    }
    slots[slot] = decoded.value;
  }
  const { openedOver, tiles } = raw;
  const knownSlot =
    typeof openedOver === "string" && hasSlot(catalog.surfaces, openedOver)
      ? openedOver
      : undefined;
  if (openedOver !== undefined && knownSlot === undefined) {
    dropped.push({ kind: "opened-over", position, value: openedOver });
  }
  const focus = isTilesFocus(tiles) ? tiles : undefined;
  if (tiles !== undefined && focus === undefined) {
    dropped.push({ kind: "tiles", position, value: tiles });
  }
  return createEntry(key, slots, focus, knownSlot);
};

/** One `[key, committed]` follow row, or null when it is malformed. */
const decodeRow = (
  catalog: Catalog,
  slot: string,
  row: unknown
): readonly [string, Committed] | null => {
  if (!Array.isArray(row)) {
    return null;
  }
  const items: readonly unknown[] = row;
  const [key, value] = items;
  if (items.length !== 2 || typeof key !== "string") {
    return null;
  }
  const committed = decodeCommitted(catalog, slot, value);
  return committed.ok ? [key, committed.value] : null;
};

const decodeFollow = (
  catalog: Catalog,
  raw: unknown,
  dropped: HistoryDrop[]
): Readonly<Record<string, FollowRows>> | undefined => {
  if (raw === undefined) {
    return undefined;
  }
  if (!isRecord(raw)) {
    dropped.push({ kind: "follow", surface: "", value: raw });
    return undefined;
  }
  const follow: Record<string, FollowRows> = {};
  for (const [slot, rows] of Object.entries(raw)) {
    if (!(hasSlot(catalog.surfaces, slot) && Array.isArray(rows))) {
      dropped.push({ kind: "follow", surface: slot, value: rows });
      continue;
    }
    const items: readonly unknown[] = rows;
    const decoded: (readonly [string, Committed])[] = [];
    for (const row of items) {
      const kept = decodeRow(catalog, slot, row);
      if (kept === null) {
        dropped.push({ kind: "follow", surface: slot, value: row });
      } else {
        decoded.push(kept);
      }
    }
    follow[slot] = decoded;
  }
  return follow;
};

/**
 * Reads saved history back. It never throws: each invalid part becomes a typed drop and the rest survives;
 * links are re-parsed against the current catalog, and keys are minted anew.
 */
export const decodeHistory = (
  catalog: Catalog,
  raw: unknown
): DecodedHistory => {
  const payload = (
    reason: Extract<HistoryDrop, { readonly kind: "payload" }>["reason"]
  ): DecodedHistory => ({
    dropped: [{ kind: "payload", reason }],
    history: null,
  });
  if (!isRecord(raw)) {
    return payload("not-a-record");
  }
  if (
    raw.version !== HISTORY_CODEC_VERSION ||
    raw.location !== LOCATION_FORMAT
  ) {
    return payload("version");
  }
  const { entries, index } = raw;
  if (!Array.isArray(entries)) {
    return payload("entries");
  }
  if (
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= entries.length
  ) {
    return payload("index");
  }
  const dropped: HistoryDrop[] = [];
  const kept: HistoryEntry[] = [];
  let current = 0;
  for (const [position, value] of entries.entries()) {
    const entry = decodeEntry(
      catalog,
      value,
      position,
      historyKey(kept.length),
      dropped
    );
    if (entry !== null) {
      kept.push(entry);
    }
    if (position === index) {
      current = Math.max(0, kept.length - 1);
    }
  }
  const follow = decodeFollow(catalog, raw.follow, dropped);
  return {
    dropped,
    history:
      kept.length === 0
        ? null
        : {
            entries: kept,
            index: current,
            ...(follow === undefined ? {} : { follow }),
          },
  };
};

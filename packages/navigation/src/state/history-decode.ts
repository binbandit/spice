import type { Catalog } from "@/catalog/catalog";
import { hasSlot, slotNames } from "@/catalog/surfaces";
import type { Link } from "@/links/link";
import { parseLocation } from "@/links/location";
import { noLinks } from "@/state/committed";
import type { Committed } from "@/state/committed";
import { createEntry, historyKey } from "@/state/history";
import { HISTORY_CODEC_VERSION, LOCATION_FORMAT } from "@/state/history-codec";
import type { DecodedHistory, HistoryDrop } from "@/state/history-codec";
import type { FollowRows, TileFocus, TilesFocus } from "@/state/types";

// Saved history is untrusted input. Each part below states what it accepts; anything else becomes a typed drop
// and the rest of the payload survives.

type Raw = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const fieldOf = (raw: Raw, field: string): unknown =>
  Object.hasOwn(raw, field) ? raw[field] : undefined;

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

// ---- the payload

type PayloadReason = Extract<
  HistoryDrop,
  { readonly kind: "payload" }
>["reason"];

interface Payload {
  readonly entries: readonly unknown[];
  readonly index: number;
  readonly follow: unknown;
}

/** What a payload must be, in the order a failure is reported. */
const readPayload = (raw: unknown): Payload | PayloadReason => {
  if (!isRecord(raw)) {
    return "not-a-record";
  }
  if (
    raw.version !== HISTORY_CODEC_VERSION ||
    raw.location !== LOCATION_FORMAT
  ) {
    return "version";
  }
  const { entries, follow, index } = raw;
  if (!Array.isArray(entries)) {
    return "entries";
  }
  const list: readonly unknown[] = entries;
  return isCount(index) && index < list.length
    ? { entries: list, follow, index }
    : "index";
};

// ---- links

type LinkReason = Extract<HistoryDrop, { readonly kind: "link" }>["reason"];

/** A slot's saved value: links re-parsed against the catalog, each one required to belong to that slot. */
const readCommitted = (
  catalog: Catalog,
  slot: string,
  value: unknown
): { readonly committed: Committed } | { readonly reason: LinkReason } => {
  const stack = catalog.surfaces[slot] === "stack";
  if (value === null || value === undefined) {
    return { committed: stack ? noLinks : null };
  }
  if (stack && !Array.isArray(value)) {
    return { reason: "not-a-list" };
  }
  const texts: readonly unknown[] = Array.isArray(value) ? value : [value];
  const links: Link[] = [];
  for (const text of texts) {
    const parsed = parseLocation(catalog, text);
    if (!parsed.ok) {
      return { reason: parsed.reason };
    }
    if (parsed.link.surface !== slot) {
      return { reason: "surface" };
    }
    links.push(parsed.link);
  }
  if (!stack) {
    return { committed: links[0] ?? null };
  }
  return { committed: links.length === 0 ? noLinks : Object.freeze(links) };
};

// ---- tile focus

/** A tileset's focus: a named pane, a tab index, the tab as a location (stored in canonical form). */
const readFocus = (catalog: Catalog, value: unknown): TileFocus | null => {
  if (!isRecord(value)) {
    return null;
  }
  const { index, pane, preview, tab } = value;
  const previewOk = preview === undefined || isNonEmptyString(preview);
  if (!(isNonEmptyString(pane) && isCount(index) && previewOk)) {
    return null;
  }
  const parsed = tab === null ? null : parseLocation(catalog, tab);
  if (parsed !== null && !parsed.ok) {
    return null;
  }
  return {
    index,
    pane,
    tab: parsed === null ? null : parsed.text,
    ...(typeof preview === "string" ? { preview } : {}),
  };
};

/** Every tileset's focus, or nothing when any of them is invalid. */
const readTiles = (catalog: Catalog, value: unknown): TilesFocus | null => {
  if (!isRecord(value)) {
    return null;
  }
  const focus: Record<string, TileFocus> = {};
  for (const [tileset, raw] of Object.entries(value)) {
    const read = readFocus(catalog, raw);
    if (read === null) {
      return null;
    }
    focus[tileset] = read;
  }
  return focus;
};

// ---- entries

/** One saved entry as decoded: its slots (or null when a link rules it out) and the drops it caused. */
interface EntryReading {
  readonly position: number;
  readonly slots: Readonly<Record<string, Committed>> | null;
  readonly openedOver: string | undefined;
  readonly tiles: TilesFocus | undefined;
  readonly drops: readonly HistoryDrop[];
}

const readEntry = (
  catalog: Catalog,
  raw: unknown,
  position: number
): EntryReading => {
  const nothing = { openedOver: undefined, slots: null, tiles: undefined };
  if (!isRecord(raw)) {
    return {
      ...nothing,
      drops: [{ kind: "entry", position, reason: "not-a-record" }],
      position,
    };
  }
  const slots: Record<string, Committed> = {};
  for (const slot of slotNames(catalog.surfaces)) {
    const value = fieldOf(raw, slot);
    const read = readCommitted(catalog, slot, value);
    // One bad link rules the whole entry out: half an entry would show a screen the user never saw.
    if ("reason" in read) {
      return {
        ...nothing,
        drops: [
          { kind: "link", position, reason: read.reason, surface: slot, value },
        ],
        position,
      };
    }
    slots[slot] = read.committed;
  }
  const drops: HistoryDrop[] = [];
  const openedOverValue = fieldOf(raw, "openedOver");
  const openedOver =
    typeof openedOverValue === "string" &&
    hasSlot(catalog.surfaces, openedOverValue)
      ? openedOverValue
      : undefined;
  if (openedOverValue !== undefined && openedOver === undefined) {
    drops.push({ kind: "opened-over", position, value: openedOverValue });
  }
  const tilesValue = fieldOf(raw, "tiles");
  const tiles =
    tilesValue === undefined
      ? undefined
      : (readTiles(catalog, tilesValue) ?? undefined);
  if (tilesValue !== undefined && tiles === undefined) {
    drops.push({ kind: "tiles", position, value: tilesValue });
  }
  return { drops, openedOver, position, slots, tiles };
};

// ---- follow memory

/** One `[key, committed]` row with a nonempty key, or null. */
const readRow = (
  catalog: Catalog,
  slot: string,
  row: unknown
): readonly [string, Committed] | null => {
  if (!Array.isArray(row)) {
    return null;
  }
  const items: readonly unknown[] = row;
  const [key, value] = items;
  if (items.length !== 2 || !isNonEmptyString(key)) {
    return null;
  }
  const read = readCommitted(catalog, slot, value);
  return "reason" in read ? null : [key, read.committed];
};

const readFollow = (
  catalog: Catalog,
  value: unknown,
  drops: HistoryDrop[]
): Readonly<Record<string, FollowRows>> | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (!isRecord(value)) {
    drops.push({ kind: "follow", surface: "", value });
    return undefined;
  }
  const follow: Record<string, FollowRows> = {};
  for (const [slot, rows] of Object.entries(value)) {
    if (!(hasSlot(catalog.surfaces, slot) && Array.isArray(rows))) {
      drops.push({ kind: "follow", surface: slot, value: rows });
      continue;
    }
    const list: readonly unknown[] = rows;
    follow[slot] = list.flatMap((row) => {
      const read = readRow(catalog, slot, row);
      if (read === null) {
        drops.push({ kind: "follow", surface: slot, value: row });
        return [];
      }
      return [read];
    });
  }
  return follow;
};

/**
 * Reads saved history back. It never throws: each invalid part becomes a typed drop and the rest survives; links
 * are re-parsed against the current catalog, keys are minted anew, and the index lands on the last surviving
 * entry at or before the saved one.
 */
export const decodeHistory = (
  catalog: Catalog,
  raw: unknown
): DecodedHistory => {
  const payload = readPayload(raw);
  if (typeof payload === "string") {
    return { dropped: [{ kind: "payload", reason: payload }], history: null };
  }
  const readings = payload.entries.map((entry, position) =>
    readEntry(catalog, entry, position)
  );
  const kept = readings.filter((reading) => reading.slots !== null);
  const dropped = readings.flatMap((reading) => reading.drops);
  const follow = readFollow(catalog, payload.follow, dropped);
  if (kept.length === 0) {
    return { dropped, history: null };
  }
  const entries = kept.map((reading, at) =>
    createEntry(
      historyKey(at),
      reading.slots ?? {},
      reading.tiles,
      reading.openedOver
    )
  );
  const index = Math.max(
    0,
    kept.findLastIndex((reading) => reading.position <= payload.index)
  );
  return {
    dropped,
    history: { entries, index, ...(follow === undefined ? {} : { follow }) },
  };
};

import type { Catalog } from "@/catalog/catalog";
import { slotNames } from "@/catalog/surfaces";
import { locationText } from "@/links/link";
import type { ParseFailure } from "@/links/location";
import { linksOf } from "@/state/committed";
import type { Committed } from "@/state/committed";
import { entryCommitted } from "@/state/history";
import type { HistoryRecord } from "@/state/types";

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
      readonly reason: ParseFailure | "not-a-list";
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

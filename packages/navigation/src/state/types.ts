import type { Surfaces } from "@/catalog/surfaces";
import type { Link } from "@/links/link";
import type { HistoryMode } from "@/links/outcomes";
import type { Committed } from "@/state/committed";

export interface PendingOpen {
  readonly link: Link;
  readonly ticket: number;
  /** The entrypoint's `resolve` hook is still running. */
  readonly resolving?: true;
}

export interface SlotState {
  readonly committed: Committed;
  readonly pending: PendingOpen | null;
}

/** Where each tileset's focus is: its focused pane and that pane's active tab (as location text). */
export interface TileFocus {
  readonly pane: string;
  readonly tab: string | null;
  readonly index: number;
  readonly preview?: string;
}
export type TilesFocus = Readonly<Record<string, TileFocus>>;

/**
 * One history entry: a field per slot holding what it committed, plus these. Entries also come from storage, so
 * slot fields are read through `asCommitted`.
 */
export type HistoryEntry = Readonly<Record<string, unknown>> & {
  readonly key: string;
  /** The slot this entry was opened over: dismissing that slot goes back instead of closing it. */
  readonly openedOver?: string;
  readonly tiles?: TilesFocus;
};

export interface History {
  readonly entries: readonly HistoryEntry[];
  readonly index: number;
}

export type NavCause =
  | "boot"
  | "open"
  | "replace"
  | "close"
  | "back"
  | "forward"
  | "restore";

/** Per-key memory of a following slot: what it showed for each key of the slot it follows, most recent last. */
export type FollowRows = readonly (readonly [
  key: string,
  committed: Committed,
])[];

/** History as it is saved and loaded: what `history.save` receives and `history.load` gives back. */
export interface HistoryRecord {
  readonly entries: readonly HistoryEntry[];
  readonly index: number;
  readonly follow?: Readonly<Record<string, FollowRows>>;
}

export interface CanonicalState {
  readonly surfaces: Readonly<Record<string, SlotState>>;
  /** Links recently shown in a slot that stay mounted hidden, most recent first, bounded by `retain`. */
  readonly recent: Readonly<Record<string, readonly Link[]>>;
  readonly history: History;
  readonly nextHistoryKey: number;
  readonly tiles: TilesFocus;
  readonly follow: Readonly<Record<string, FollowRows>>;
  readonly followKeys: Readonly<Record<string, string | null>>;
  /** What each slot shows when nothing is open: its index entrypoint, or nothing. */
  readonly idle: Readonly<Record<string, Committed>>;
  readonly kinds: Surfaces;
  readonly cause: NavCause;
  /** Moves exactly when a slot's committed links change or its pending open clears; loader reads key on it. */
  readonly revisions: Readonly<Record<string, number>>;
}

export type NavigationCommand =
  | {
      readonly kind: "open-pending";
      readonly link: Link;
      readonly ticket: number;
      readonly resolving?: true;
    }
  /** Clears the slot's pending open; with `ticket`, only while that open is the pending one. */
  | {
      readonly kind: "cancel-pending";
      readonly surface: string;
      readonly ticket?: number;
    }
  | {
      readonly kind: "open";
      readonly link: Link;
      readonly history: HistoryMode;
    }
  | {
      readonly kind: "push";
      readonly link: Link;
      readonly history: HistoryMode;
    }
  /** Removes `link` when it is still the top of its stack. */
  | {
      readonly kind: "pop";
      readonly link: Link;
      readonly history: HistoryMode;
    }
  | {
      readonly kind: "close";
      readonly surface: string;
      readonly history: HistoryMode;
    }
  /** Shows the entry with `key`, first rewriting it to `entry` when given (a restore that redirected). */
  | {
      readonly kind: "present";
      readonly key: string;
      readonly entry?: HistoryEntry;
    }
  /** Drops entries (links that can no longer open) and the equal neighbours that leaves. */
  | { readonly kind: "prune-history"; readonly drop: readonly string[] }
  | {
      readonly kind: "tiles";
      readonly tiles: TilesFocus;
      readonly history: HistoryMode;
    }
  /** Rewrites a tab's text in the tile focus of every entry (a draft that became real). */
  | {
      readonly kind: "retarget-tiles";
      readonly from: string;
      readonly to: string;
      readonly tilesets?: readonly string[];
    }
  /** Boot restore: entries after the current one, and saved follow memory. */
  | {
      readonly kind: "install-history";
      readonly entries: readonly HistoryEntry[];
      readonly index: number;
      readonly follow?: Readonly<Record<string, FollowRows>>;
    }
  /** Moves follow memory from key `from` to `to`; `carried` is what `to` remembers instead, when given. */
  | {
      readonly kind: "rekey";
      readonly surface: string;
      readonly from: string;
      readonly to: string;
      readonly carried?: Committed;
    }
  | { readonly kind: "forget-recent" };

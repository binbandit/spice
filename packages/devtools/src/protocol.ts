// The panel protocol: what a running app (the collector) and a panel or bridge say to each other.
import type { CommitKind, MeasureEntry, RenderEvent } from "@usespice/core";

import type { EncodedValue } from "@/collector/encode";

export const protocolVersion = 5;

/**
 * `early`: the hook was installed before the app created its stores, so every target is visible.
 * `late`: the collector installed the hook itself; stores created before it are missing.
 */
export type HookMode = "early" | "late";

export type StoreFamilyKind = "named" | "resource" | "derived";

export interface StoreRow {
  /** Unique per collector: a repeated store name gets a `#N` suffix. */
  readonly name: string;
  readonly family: StoreFamilyKind;
  /** Null for a stale derived store: reading its version would recompute it. */
  readonly version: number | null;
  /** Null until a commit was seen (plain stores only report commits that arrive while watched). */
  readonly lastCommit: CommitKind | null;
  /** `computed`/`stale` for derived stores, the snapshot status for resources, null otherwise. */
  readonly status: string | null;
  readonly subscribers: number;
  readonly dependencies?: readonly string[];
  readonly recomputes?: number;
}

export interface GraphRow {
  /** `registry#N`. */
  readonly name: string;
  readonly stores: readonly {
    readonly name: string;
    readonly dependencies: readonly string[];
    /** `file:line:column` of the `declareStore` call, when the hook was early enough to capture it. */
    readonly site: string | null;
  }[];
}

export interface FamilyRow {
  readonly name: string;
  readonly members: readonly {
    readonly key: string;
    readonly name: string;
  }[];
}

export interface EdgeRow {
  readonly name: string;
  readonly role: string;
  readonly methods: readonly string[];
}

export interface AppRow {
  readonly name: string;
  readonly location: EncodedValue;
  readonly entrypoints: readonly {
    readonly id: string;
    readonly surface: string | null;
  }[];
  readonly canNavigate: boolean;
  /** Whether the app reports render timings (the Renders page). */
  readonly tracesRenders: boolean;
  /** Render budgets by budget id, in ms. */
  readonly budgets: Readonly<Record<string, number>>;
}

/** Every collection is keyed by its rows' `name`. */
export interface Snapshot {
  readonly warnings: readonly string[];
  readonly stores: readonly StoreRow[];
  readonly graphs: readonly GraphRow[];
  readonly families: readonly FamilyRow[];
  readonly edges: readonly EdgeRow[];
  readonly apps: readonly AppRow[];
}

export type Collection = Exclude<keyof Snapshot, "warnings">;

export interface RowPatch<Row> {
  readonly set: readonly Row[];
  readonly remove: readonly string[];
}

export type SnapshotPatch = {
  readonly [K in Collection]?: RowPatch<Snapshot[K][number]>;
};

export interface StoreCommit {
  readonly name: string;
  readonly version: number;
  readonly kind: CommitKind;
}

/** Collector to panel. */
export type ProcessMessage =
  | {
      readonly type: "hello";
      readonly protocol: typeof protocolVersion;
      readonly hookMode: HookMode;
      readonly label: string;
    }
  /** The label changed after `hello`: the page navigated, and the default label is its URL. */
  | { readonly type: "label"; readonly label: string }
  | { readonly type: "snapshot"; readonly snapshot: Snapshot }
  | { readonly type: "snapshot-patch"; readonly patch: SnapshotPatch }
  | { readonly type: "store-commits"; readonly commits: readonly StoreCommit[] }
  | {
      readonly type: "store-value";
      readonly id: number;
      readonly name: string;
      readonly version: number;
      readonly stale: boolean;
      readonly value: EncodedValue;
      readonly truncated: boolean;
    }
  | {
      readonly type: "store-missing";
      readonly id: number;
      readonly name: string;
    }
  | { readonly type: "measures"; readonly entries: readonly MeasureEntry[] }
  | {
      readonly type: "renders";
      readonly app: string;
      readonly events: readonly RenderEvent[];
    }
  | {
      readonly type: "navigate-result";
      readonly id: number;
      readonly ok: boolean;
      readonly error: string | null;
    };

/** Panel to collector. */
export type PanelMessage =
  | { readonly type: "connect" }
  | {
      readonly type: "watch";
      readonly watching: boolean;
      readonly measuring: boolean;
    }
  /** A fresh full snapshot, for counts that change without a commit (subscribers). */
  | { readonly type: "refresh" }
  | { readonly type: "read-store"; readonly id: number; readonly name: string }
  | {
      readonly type: "navigate";
      readonly id: number;
      readonly app: string;
      readonly location: string;
    };

export const emptySnapshot: Snapshot = {
  apps: [],
  edges: [],
  families: [],
  graphs: [],
  stores: [],
  warnings: [],
};

const patchRows = <Row extends { readonly name: string }>(
  rows: readonly Row[],
  patch: RowPatch<Row> | undefined
): readonly Row[] => {
  if (patch === undefined) {
    return rows;
  }
  const byName = new Map(rows.map((row) => [row.name, row]));
  for (const name of patch.remove) {
    byName.delete(name);
  }
  for (const row of patch.set) {
    byName.set(row.name, row);
  }
  return [...byName.values()];
};

/** Applies a patch; collections it does not mention keep their arrays. */
export const applyPatch = (
  snapshot: Snapshot,
  patch: SnapshotPatch
): Snapshot => ({
  ...snapshot,
  apps: patchRows(snapshot.apps, patch.apps),
  edges: patchRows(snapshot.edges, patch.edges),
  families: patchRows(snapshot.families, patch.families),
  graphs: patchRows(snapshot.graphs, patch.graphs),
  stores: patchRows(snapshot.stores, patch.stores),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Panel messages arrive over channels a page shares with other code: check before trusting. */
export const isPanelMessage = (value: unknown): value is PanelMessage => {
  if (!isRecord(value)) {
    return false;
  }
  switch (value.type) {
    case "connect":
    case "refresh": {
      return true;
    }
    case "watch": {
      return (
        typeof value.watching === "boolean" &&
        typeof value.measuring === "boolean"
      );
    }
    case "read-store": {
      return typeof value.id === "number" && typeof value.name === "string";
    }
    case "navigate": {
      return (
        typeof value.id === "number" &&
        typeof value.app === "string" &&
        typeof value.location === "string"
      );
    }
    default: {
      return false;
    }
  }
};

const processTypes = new Set<string>([
  "hello",
  "label",
  "snapshot",
  "snapshot-patch",
  "store-commits",
  "store-value",
  "store-missing",
  "measures",
  "renders",
  "navigate-result",
] satisfies ProcessMessage["type"][]);

/** Shape check only: the collector is part of the app the panel inspects. */
export const isProcessMessage = (value: unknown): value is ProcessMessage =>
  isRecord(value) &&
  typeof value.type === "string" &&
  processTypes.has(value.type);

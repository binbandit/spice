import { identical } from "@/state/committed";
import type { Committed } from "@/state/committed";
import type { FollowRows } from "@/state/types";

/** Keys a following slot remembers; the least recently used go first. */
export const FOLLOW_LIMIT = 200;

export const noRows: FollowRows = Object.freeze([]);

export const rowFor = (rows: FollowRows, key: string): Committed | undefined =>
  rows.find(([rowKey]) => rowKey === key)?.[1];

/** Writes `committed` under `key` as the most recent row. */
export const remember = (
  rows: FollowRows,
  key: string,
  committed: Committed
): FollowRows => {
  const last = rows.at(-1);
  if (last !== undefined && last[0] === key && identical(last[1], committed)) {
    return rows;
  }
  return [
    ...rows.filter(([rowKey]) => rowKey !== key),
    [key, committed] as const,
  ].slice(-FOLLOW_LIMIT);
};

/**
 * Moves the row of `from` to `to` (a draft that became real keeps its side content). A row `to` already has wins,
 * unless `from` is the live key: then the slot's current content is what the new key should bring back. `carried`
 * replaces the moved content (per-key tiles merged `from`'s row into `to`'s).
 */
export const rekeyRows = (
  rows: FollowRows,
  change: {
    readonly from: string;
    readonly to: string;
    readonly carried?: Committed;
  },
  liveKey: string | null
): FollowRows => {
  const moved = rowFor(rows, change.from);
  if (moved === undefined || change.from === change.to) {
    return rows;
  }
  const rest = rows.filter(([rowKey]) => rowKey !== change.from);
  if (rowFor(rest, change.to) !== undefined && liveKey !== change.from) {
    return rest;
  }
  return remember(rest, change.to, change.carried ?? moved);
};

/** Saved rows under the live ones: the live memory is more recent than anything loaded. */
export const mergeRows = (loaded: FollowRows, live: FollowRows): FollowRows => {
  let rows = noRows;
  for (const [key, committed] of [...loaded, ...live]) {
    rows = remember(rows, key, committed);
  }
  return rows;
};

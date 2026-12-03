import { slotNames } from "@/catalog/surfaces";
import type { Surfaces } from "@/catalog/surfaces";
import type { HistoryMode } from "@/links/outcomes";
import { asCommitted, identical, sameContent } from "@/state/committed";
import type { Committed } from "@/state/committed";
import type {
  CanonicalState,
  History,
  HistoryEntry,
  TilesFocus,
} from "@/state/types";

export const HISTORY_LIMIT = 50;

export const historyKey = (serial: number): string => `history-${serial}`;

/** A slot's value in an entry; entries can come from storage, so anything that is not links reads as nothing. */
export const entryCommitted = (entry: HistoryEntry, slot: string): Committed =>
  Object.hasOwn(entry, slot) ? asCommitted(entry[slot]) : null;

export const createEntry = (
  key: string,
  slots: Readonly<Record<string, Committed>>,
  tiles: TilesFocus | undefined,
  openedOver: string | undefined
): HistoryEntry =>
  Object.freeze({
    ...slots,
    key,
    ...(tiles === undefined || Object.keys(tiles).length === 0
      ? {}
      : { tiles }),
    ...(openedOver === undefined ? {} : { openedOver }),
  });

export const sameFocus = (
  a: TilesFocus | undefined,
  b: TilesFocus | undefined
): boolean => {
  if (a === b) {
    return true;
  }
  const left = Object.entries(a ?? {});
  if (left.length !== Object.keys(b ?? {}).length) {
    return false;
  }
  return left.every(([tileset, focus]) => {
    const other = b?.[tileset];
    return (
      other !== undefined &&
      other.pane === focus.pane &&
      other.tab === focus.tab &&
      other.index === focus.index &&
      other.preview === focus.preview
    );
  });
};

/** Entries are equal when every slot shows the same texts and the tiles have the same focus. */
export const sameEntry = (
  a: HistoryEntry,
  b: HistoryEntry,
  kinds: Surfaces
): boolean =>
  slotNames(kinds).every((slot) =>
    sameContent(entryCommitted(a, slot), entryCommitted(b, slot))
  ) && sameFocus(a.tiles, b.tiles);

const withEntry = (
  history: History,
  index: number,
  entry: HistoryEntry
): History => ({
  entries: history.entries.with(index, entry),
  index: history.index,
});

/** Rewrites the current entry in place (keeping its key), or keeps it when nothing in it changes. */
const rewriteCurrent = (
  history: History,
  slots: Readonly<Record<string, Committed>>,
  tiles: TilesFocus,
  idle: Readonly<Record<string, Committed>>
): History => {
  const current = history.entries[history.index];
  if (current === undefined) {
    return history;
  }
  const unchanged =
    Object.entries(slots).every(([slot, committed]) =>
      identical(entryCommitted(current, slot), committed)
    ) && sameFocus(current.tiles, tiles);
  if (unchanged) {
    return history;
  }
  // The entry keeps its `openedOver` while that slot still shows something: dismiss can still go back from it.
  const { openedOver } = current;
  const keepsOpenedOver =
    openedOver !== undefined &&
    !sameContent(slots[openedOver] ?? null, idle[openedOver] ?? null);
  return withEntry(
    history,
    history.index,
    createEntry(
      current.key,
      slots,
      tiles,
      keepsOpenedOver ? openedOver : undefined
    )
  );
};

/** Appends after the current entry, dropping the forward entries and the oldest ones past the limit. */
const append = (
  state: CanonicalState,
  entry: HistoryEntry
): Pick<CanonicalState, "history" | "nextHistoryKey"> => {
  const { history } = state;
  const entries = [...history.entries.slice(0, history.index + 1), entry].slice(
    -HISTORY_LIMIT
  );
  return {
    history: { entries, index: entries.length - 1 },
    nextHistoryKey: state.nextHistoryKey + 1,
  };
};

/**
 * Records a slot change: `push` appends an entry unless it equals the current one, `replace` rewrites the current
 * entry. `openedOver` names the slot a pushed entry was opened over.
 */
export const recordChange = (
  state: CanonicalState,
  slots: Readonly<Record<string, Committed>>,
  mode: HistoryMode,
  openedOver: string | undefined
): Pick<CanonicalState, "history" | "nextHistoryKey"> => {
  const { history } = state;
  const current = history.entries[history.index];
  const candidate = createEntry(
    historyKey(state.nextHistoryKey),
    slots,
    state.tiles,
    openedOver
  );
  if (
    mode === "replace" ||
    (current !== undefined && sameEntry(current, candidate, state.kinds))
  ) {
    return {
      history: rewriteCurrent(history, slots, state.tiles, state.idle),
      nextHistoryKey: state.nextHistoryKey,
    };
  }
  return append(state, candidate);
};

/** Records a change of tile focus: `push` adds an entry, `replace` rewrites the current one. */
export const recordTiles = (
  state: CanonicalState,
  slots: Readonly<Record<string, Committed>>,
  tiles: TilesFocus,
  mode: HistoryMode
): Pick<CanonicalState, "history" | "nextHistoryKey"> => {
  const current = state.history.entries[state.history.index];
  if (
    current === undefined ||
    mode === "replace" ||
    sameFocus(current.tiles, tiles)
  ) {
    return {
      history: rewriteCurrent(state.history, slots, tiles, state.idle),
      nextHistoryKey: state.nextHistoryKey,
    };
  }
  return append(
    state,
    createEntry(historyKey(state.nextHistoryKey), slots, tiles, undefined)
  );
};

/** The entry `step` moves to: the nearest one in that direction that differs from the current entry. */
export const stepTarget = (
  history: History,
  step: number,
  kinds: Surfaces
): number | null => {
  const current = history.entries[history.index];
  if (current === undefined || step === 0) {
    return null;
  }
  const direction = Math.sign(step);
  let remaining = Math.abs(step);
  let found: number | null = null;
  let previous = current;
  for (
    let index = history.index + direction;
    index >= 0 && index < history.entries.length && remaining > 0;
    index += direction
  ) {
    const entry = history.entries[index];
    if (entry !== undefined && !sameEntry(entry, previous, kinds)) {
      found = index;
      previous = entry;
      remaining -= 1;
    }
  }
  return remaining === 0 ? found : null;
};

/** Removes the dropped entries and then any entry equal to the one before it; the current entry stays current. */
export const pruneEntries = (
  history: History,
  drop: ReadonlySet<string>,
  kinds: Surfaces
): History => {
  const currentKey = history.entries[history.index]?.key;
  const kept: HistoryEntry[] = [];
  let index = 0;
  for (const entry of history.entries) {
    if (drop.has(entry.key) && entry.key !== currentKey) {
      continue;
    }
    const last = kept.at(-1);
    if (last !== undefined && sameEntry(last, entry, kinds)) {
      if (entry.key === currentKey) {
        kept[kept.length - 1] = entry;
      }
    } else {
      kept.push(entry);
    }
    if (entry.key === currentKey) {
      index = kept.length - 1;
    }
  }
  return kept.length === history.entries.length
    ? history
    : { entries: kept, index };
};

/**
 * Boot restore: puts saved entries after the current one. When they do not all fit under the limit, the window
 * starts at the saved current entry and keeps what follows it, moving back only as far as the end requires.
 */
export const installEntries = (
  state: CanonicalState,
  entries: readonly HistoryEntry[],
  index: number
): Pick<CanonicalState, "history" | "nextHistoryKey"> => {
  const { history } = state;
  const head = history.entries.slice(0, history.index + 1);
  const room = Math.max(0, HISTORY_LIMIT - head.length);
  const target = Math.min(Math.max(index, 0), entries.length - 1);
  const start = Math.min(target, Math.max(0, entries.length - room));
  const window = entries.slice(start, start + room);
  if (window.length === 0) {
    return { history, nextHistoryKey: state.nextHistoryKey };
  }
  const installed = window.map((entry, offset) =>
    Object.freeze({ ...entry, key: historyKey(state.nextHistoryKey + offset) })
  );
  return {
    history: {
      entries: [...head, ...installed],
      index: head.length + target - start,
    },
    nextHistoryKey: state.nextHistoryKey + installed.length,
  };
};

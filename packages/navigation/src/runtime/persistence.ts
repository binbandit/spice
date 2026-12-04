import type { Catalog } from "@/catalog/catalog";
import { followersOf, slotNames, unsavedSlots } from "@/catalog/surfaces";
import type { Surfaces } from "@/catalog/surfaces";
import { detach } from "@/detach";
import { entryOf } from "@/runtime/context";
import type { RuntimeContext } from "@/runtime/context";
import { linksOf } from "@/state/committed";
import { noRows } from "@/state/follow";
import { entryCommitted, sameEntry } from "@/state/history";
import type {
  CanonicalState,
  FollowRows,
  HistoryEntry,
  HistoryRecord,
} from "@/state/types";

/**
 * The record to save: slots declared `persist: false` read as idle, and the equal neighbours that leaves are
 * merged (the index follows the current entry).
 */
export const savedHistory = (state: CanonicalState): HistoryRecord => {
  const unsaved = unsavedSlots(state.kinds);
  const entries: HistoryEntry[] = [];
  let index = 0;
  for (const [position, entry] of state.history.entries.entries()) {
    const saved =
      unsaved.length === 0
        ? entry
        : Object.freeze({
            ...entry,
            ...Object.fromEntries(
              unsaved.map((slot) => [slot, state.idle[slot] ?? null])
            ),
          });
    const last = entries.at(-1);
    if (last === undefined || !sameEntry(last, saved, state.kinds)) {
      entries.push(saved);
    }
    if (position === state.history.index) {
      index = entries.length - 1;
    }
  }
  return { entries, follow: followOf(state.kinds, state), index };
};

const followOf = (
  kinds: Surfaces,
  state: CanonicalState
): Readonly<Record<string, FollowRows>> =>
  Object.fromEntries(
    followersOf(kinds).map(([follower]) => [
      follower,
      state.follow[follower] ?? noRows,
    ])
  );

/** Boot restore installs saved history only while nothing happened yet: one entry and nothing pending. */
export const untouched = (state: CanonicalState): boolean =>
  state.history.entries.length === 1 &&
  slotNames(state.kinds).every(
    (slot) => (state.surfaces[slot]?.pending ?? null) === null
  );

export interface HistoryPersistence {
  readonly load: () => Promise<HistoryRecord | null>;
  readonly save: (record: HistoryRecord) => void;
  readonly onLoadError?: (error: unknown) => void;
}

/** Whether every link of `entry` names an entrypoint `catalog` has. */
const isKnown = (catalog: Catalog, entry: HistoryEntry): boolean =>
  slotNames(catalog.surfaces).every((slot) =>
    linksOf(entryCommitted(entry, slot)).every(
      (link) => entryOf(catalog, link) !== null
    )
  );

const install = (context: RuntimeContext, record: HistoryRecord): number => {
  // Entries naming entrypoints this catalog no longer has are left out; the index keeps its place.
  const known = (entry: HistoryEntry) => isKnown(context.catalog, entry);
  const kept = record.entries.filter(known);
  const index = Math.max(
    0,
    record.entries.slice(0, record.index + 1).filter(known).length - 1
  );
  context.store.dispatch({
    entries: kept,
    index,
    kind: "install-history",
    ...(record.follow === undefined ? {} : { follow: record.follow }),
  });
  return context.store.getCanonicalSnapshot().history.index;
};

const loadSaved = async (
  context: RuntimeContext,
  persistence: HistoryPersistence,
  boot: {
    readonly restore: (index: number) => Promise<unknown>;
    readonly untouched: () => boolean;
    readonly ready: () => Promise<unknown>;
  }
): Promise<void> => {
  let record: HistoryRecord | null;
  try {
    record = await persistence.load();
    // Saved routes name saved tilesets: those load first.
    await boot.ready();
  } catch (error) {
    persistence.onLoadError?.(error);
    return;
  }
  if (record !== null && boot.untouched()) {
    await boot.restore(install(context, record));
  }
};

/**
 * Saves history (coalesced per microtask: one navigation dispatches several commands) and, at boot, installs the
 * saved history while the user has not navigated yet, then restores its current entry.
 */
export const connectHistory = (
  context: RuntimeContext,
  persistence: HistoryPersistence,
  boot: {
    readonly restore: (index: number) => Promise<unknown>;
    readonly untouched: () => boolean;
    readonly ready: () => Promise<unknown>;
  }
): void => {
  const { store } = context;
  let queued = false;
  let saved: Pick<CanonicalState, "history" | "follow"> | null = null;
  store.subscribe(() => {
    if (queued) {
      return;
    }
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const state = store.getCanonicalSnapshot();
      if (saved?.history === state.history && saved.follow === state.follow) {
        return;
      }
      saved = { follow: state.follow, history: state.history };
      persistence.save(savedHistory(state));
    });
  });
  detach(loadSaved(context, persistence, boot));
};

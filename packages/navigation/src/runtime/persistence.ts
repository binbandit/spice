import { followersOf, slotNames, unsavedSlots } from "@/catalog/surfaces";
import type { Surfaces } from "@/catalog/surfaces";
import { detach } from "@/detach";
import type { RuntimeContext } from "@/runtime/context";
import type { Committed } from "@/state/committed";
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

/** What restoring saved history at boot needs from the runtime. */
interface Boot {
  /** Whether `entry` can show, given what each slot shows already. */
  readonly canShow: (
    entry: HistoryEntry,
    shownIn: (slot: string) => Committed
  ) => boolean;
  readonly restore: (index: number) => Promise<unknown>;
  readonly untouched: () => boolean;
  readonly ready: () => Promise<unknown>;
}

const install = (
  context: RuntimeContext,
  record: HistoryRecord,
  boot: Boot
): number => {
  // Entries that cannot show (blocked, or no longer in this catalog) are left out; the index keeps its place. The
  // saved current entry was open, so what it shows may stay when it is retained.
  const current = record.entries[record.index];
  const shownIn = (slot: string) =>
    current === undefined ? null : entryCommitted(current, slot);
  const shows = (entry: HistoryEntry) => boot.canShow(entry, shownIn);
  const kept = record.entries.filter(shows);
  const index = Math.max(
    0,
    record.entries.slice(0, record.index + 1).filter(shows).length - 1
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
  boot: Boot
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
    // A superseded screen loader can outlive the restore. Only installation must precede saving.
    detach(boot.restore(install(context, record, boot)));
  }
};

/**
 * Saves history (coalesced per microtask: one navigation dispatches several commands) and, at boot, installs the
 * saved history while the user has not navigated yet, then restores its current entry.
 */
export const connectHistory = (
  context: RuntimeContext,
  persistence: HistoryPersistence,
  boot: Boot
): void => {
  const { store } = context;
  let queued = false;
  let saved: Pick<CanonicalState, "history" | "follow"> | null = null;
  // Applying facts to saved tabs can change focus before history.load has returned.
  let loading = true;
  const save = () => {
    queued = false;
    const state = store.getCanonicalSnapshot();
    if (saved?.history === state.history && saved.follow === state.follow) {
      return;
    }
    saved = { follow: state.follow, history: state.history };
    persistence.save(savedHistory(state));
  };
  store.subscribe(() => {
    if (!queued && !loading) {
      queueMicrotask(save);
    }
    queued = true;
  });
  detach(
    loadSaved(context, persistence, boot).finally(() => {
      loading = false;
      if (queued) {
        queueMicrotask(save);
      }
    })
  );
};

import {
  coveringSlots,
  followersOf,
  retainOf,
  slotNames,
} from "@/catalog/surfaces";
import type { HistoryMode } from "@/links/outcomes";
import { identical, linksOf, sameContent } from "@/state/committed";
import type { Committed } from "@/state/committed";
import { Draft } from "@/state/draft";
import { noRows, remember, rowFor } from "@/state/follow";
import { recordChange, recordTiles } from "@/state/history";
import { nextRecent, noRecent } from "@/state/recent";
import type {
  CanonicalState,
  FollowRows,
  History,
  NavCause,
  SlotState,
  TilesFocus,
} from "@/state/types";

export interface ReduceContext {
  /** The key a following slot files its content under, read from the state about to be committed. */
  readonly keyOf: (follower: string, state: CanonicalState) => string | null;
}

/** How a slot change lands in history. */
export type Recording =
  | {
      readonly kind: "change";
      readonly mode: HistoryMode;
      readonly openedOver: string | undefined;
    }
  | { readonly kind: "tiles"; readonly mode: HistoryMode }
  | { readonly kind: "present"; readonly history: History };

export interface SlotChange {
  readonly surfaces: Readonly<Record<string, SlotState>>;
  readonly tiles?: TilesFocus;
  readonly cause?: NavCause;
  readonly record: Recording;
  /** Following slots whose key changes swap to what they showed for the new key (a present restores them instead). */
  readonly swap: boolean;
}

const emptySlot: SlotState = Object.freeze({ committed: null, pending: null });

export const slotOf = (state: CanonicalState, slot: string): SlotState =>
  state.surfaces[slot] ?? emptySlot;

export const idleOf = (state: CanonicalState, slot: string): Committed =>
  state.idle[slot] ?? null;

export const isIdle = (state: CanonicalState, slot: string): boolean => {
  const { committed, pending } = slotOf(state, slot);
  return pending === null && sameContent(committed, idleOf(state, slot));
};

export const committedOf = (
  state: Pick<CanonicalState, "kinds" | "surfaces">
): Readonly<Record<string, Committed>> =>
  Object.fromEntries(
    slotNames(state.kinds).map((slot) => [
      slot,
      state.surfaces[slot]?.committed ?? null,
    ])
  );

/** The slots with `slot` showing `committed`, and the slots covering it back at idle. */
export const openInto = (
  state: CanonicalState,
  slot: string,
  committed: Committed
): Readonly<Record<string, SlotState>> => {
  const surfaces = new Draft(state.surfaces);
  surfaces.set(slot, { committed, pending: null });
  for (const covering of coveringSlots(state.kinds, slot)) {
    if (!isIdle(state, covering)) {
      surfaces.set(covering, {
        committed: idleOf(state, covering),
        pending: null,
      });
    }
  }
  return surfaces.done();
};

/** Swaps following slots whose key changed and keeps their memory of the live key current. */
const follow = (
  previous: CanonicalState,
  staged: CanonicalState,
  context: ReduceContext,
  swap: boolean
): CanonicalState => {
  const surfaces = new Draft(staged.surfaces);
  const keys = new Draft<string | null>(staged.followKeys);
  const rows = new Draft<FollowRows>(staged.follow);
  for (const [follower] of followersOf(staged.kinds)) {
    const key = context.keyOf(follower, {
      ...staged,
      surfaces: surfaces.done(),
    });
    const keyChanged = key !== (previous.followKeys[follower] ?? null);
    const memory = rows.get(follower) ?? noRows;
    if (swap && keyChanged) {
      const content =
        (key === null ? undefined : rowFor(memory, key)) ??
        idleOf(staged, follower);
      const shown = surfaces.get(follower);
      if (
        shown === undefined ||
        !identical(shown.committed, content) ||
        shown.pending !== null
      ) {
        surfaces.set(follower, { committed: content, pending: null });
      }
    }
    if (keyChanged) {
      keys.set(follower, key);
    }
    if (key !== null) {
      const remembered = remember(
        memory,
        key,
        surfaces.get(follower)?.committed ?? null
      );
      if (remembered !== memory) {
        rows.set(follower, remembered);
      }
    }
  }
  return {
    ...staged,
    follow: rows.done(),
    followKeys: keys.done(),
    surfaces: surfaces.done(),
  };
};

const recentFor = (
  previous: CanonicalState,
  surfaces: Readonly<Record<string, SlotState>>
): CanonicalState["recent"] => {
  const recent = new Draft(previous.recent);
  for (const slot of slotNames(previous.kinds)) {
    const shown = slotOf(previous, slot).committed;
    const next = surfaces[slot]?.committed ?? null;
    if (identical(shown, next)) {
      continue;
    }
    const before = recent.get(slot) ?? noRecent;
    const after = nextRecent({
      next: linksOf(next),
      recent: before,
      retain: retainOf(previous.kinds, slot),
      shown: linksOf(shown),
    });
    if (after !== before) {
      recent.set(slot, after);
    }
  }
  return recent.done();
};

const recorded = (
  state: CanonicalState,
  staged: CanonicalState,
  record: Recording
): Pick<CanonicalState, "history" | "nextHistoryKey"> => {
  const slots = committedOf(staged);
  switch (record.kind) {
    case "change": {
      return recordChange(staged, slots, record.mode, record.openedOver);
    }
    case "tiles": {
      return recordTiles(staged, slots, staged.tiles, record.mode);
    }
    default: {
      return {
        history: record.history,
        nextHistoryKey: state.nextHistoryKey,
      };
    }
  }
};

/**
 * Commits a slot change: following slots swap (or keep their memory current), recents move, and history records
 * the result, so one entry holds everything the change showed.
 */
export const commit = (
  state: CanonicalState,
  change: SlotChange,
  context: ReduceContext
): CanonicalState => {
  const staged = follow(
    state,
    {
      ...state,
      surfaces: change.surfaces,
      tiles: change.tiles ?? state.tiles,
    },
    context,
    change.swap
  );
  return {
    ...staged,
    ...recorded(state, staged, change.record),
    cause: change.cause ?? state.cause,
    recent: recentFor(state, staged.surfaces),
  };
};

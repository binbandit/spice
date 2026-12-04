import { coveringSlots, followersOf, slotNames } from "@/catalog/surfaces";
import type { Link } from "@/links/link";
import type { HistoryMode } from "@/links/outcomes";
import { commit, idleOf, isIdle, openInto, slotOf } from "@/state/commit";
import type { ReduceContext } from "@/state/commit";
import {
  committedAs,
  committedFor,
  identical,
  linksOf,
  topOf,
} from "@/state/committed";
import type { Committed } from "@/state/committed";
import { Draft } from "@/state/draft";
import { mergeRows, noRows, rekeyRows } from "@/state/follow";
import {
  entryCommitted,
  installEntries,
  pruneEntries,
  sameFocus,
} from "@/state/history";
import { noRecent } from "@/state/recent";
import { StackSlotError } from "@/state/stack-slot-error";
import type {
  CanonicalState,
  History,
  NavCause,
  NavigationCommand,
  TilesFocus,
} from "@/state/types";

export type { ReduceContext } from "@/state/commit";

type Command<Kind extends NavigationCommand["kind"]> = Extract<
  NavigationCommand,
  { readonly kind: Kind }
>;

/** A pushed entry records the slot it was opened over when that slot showed another entrypoint. */
const openedOverFor = (
  state: CanonicalState,
  link: Link
): string | undefined => {
  const shown = topOf(slotOf(state, link.surface).committed);
  return shown !== null && shown.entrypointId !== link.entrypointId
    ? link.surface
    : undefined;
};

const causeOf = (mode: HistoryMode): NavCause =>
  mode === "replace" ? "replace" : "open";

const assertStack = (state: CanonicalState, slot: string): void => {
  if (state.kinds[slot] !== "stack") {
    throw new StackSlotError(slot);
  }
};

const openPending = (
  state: CanonicalState,
  command: Command<"open-pending">
): CanonicalState => {
  const slot = command.link.surface;
  return {
    ...state,
    surfaces: {
      ...state.surfaces,
      [slot]: {
        committed: slotOf(state, slot).committed,
        pending: {
          link: command.link,
          ticket: command.ticket,
          ...(command.resolving === true ? { resolving: true } : {}),
        },
      },
    },
  };
};

const cancelPending = (
  state: CanonicalState,
  command: Command<"cancel-pending">
): CanonicalState => {
  const { committed, pending } = slotOf(state, command.surface);
  if (
    pending === null ||
    (command.ticket !== undefined && pending.ticket !== command.ticket)
  ) {
    return state;
  }
  return {
    ...state,
    surfaces: {
      ...state.surfaces,
      [command.surface]: { committed, pending: null },
    },
  };
};

/** Commits a link into its slot (alone, or on top of its stack), resetting the slots covering it. */
const show = (
  state: CanonicalState,
  link: Link,
  committed: Committed,
  history: HistoryMode,
  context: ReduceContext
): CanonicalState =>
  commit(
    state,
    {
      cause: causeOf(history),
      record: {
        kind: "change",
        mode: history,
        openedOver: openedOverFor(state, link),
      },
      surfaces: openInto(state, link.surface, committed),
      swap: true,
    },
    context
  );

const open = (
  state: CanonicalState,
  command: Command<"open">,
  context: ReduceContext
): CanonicalState => {
  const { link } = command;
  const slot = slotOf(state, link.surface);
  const committed = committedFor(state.kinds[link.surface] ?? "single", link);
  // The very same link with nothing pending and nothing covering it: there is nothing to commit.
  const settled =
    identical(slot.committed, committed) &&
    slot.pending === null &&
    coveringSlots(state.kinds, link.surface).every((covering) =>
      isIdle(state, covering)
    );
  return settled
    ? state
    : show(state, link, committed, command.history, context);
};

const push = (
  state: CanonicalState,
  command: Command<"push">,
  context: ReduceContext
): CanonicalState => {
  const { link } = command;
  assertStack(state, link.surface);
  const stack = Object.freeze([
    ...linksOf(slotOf(state, link.surface).committed),
    link,
  ]);
  return show(state, link, stack, command.history, context);
};

/** Puts `slot` back to `committed` as a close. */
const closeTo = (
  state: CanonicalState,
  slot: string,
  committed: Committed,
  history: HistoryMode,
  context: ReduceContext
): CanonicalState =>
  commit(
    state,
    {
      cause: "close",
      record: { kind: "change", mode: history, openedOver: undefined },
      surfaces: { ...state.surfaces, [slot]: { committed, pending: null } },
      swap: true,
    },
    context
  );

const pop = (
  state: CanonicalState,
  command: Command<"pop">,
  context: ReduceContext
): CanonicalState => {
  const slot = command.link.surface;
  assertStack(state, slot);
  const stack = linksOf(slotOf(state, slot).committed);
  if (stack.at(-1) !== command.link || isIdle(state, slot)) {
    return state;
  }
  const rest = stack.slice(0, -1);
  return closeTo(
    state,
    slot,
    rest.length > 0 ? Object.freeze(rest) : idleOf(state, slot),
    command.history,
    context
  );
};

const close = (
  state: CanonicalState,
  command: Command<"close">,
  context: ReduceContext
): CanonicalState =>
  isIdle(state, command.surface)
    ? state
    : closeTo(
        state,
        command.surface,
        idleOf(state, command.surface),
        command.history,
        context
      );

const causeOfStep = (from: number, to: number): NavCause => {
  if (to < from) {
    return "back";
  }
  return to > from ? "forward" : "restore";
};

const present = (
  state: CanonicalState,
  command: Command<"present">,
  context: ReduceContext
): CanonicalState => {
  const { history } = state;
  const index = history.entries.findIndex((entry) => entry.key === command.key);
  const stored = history.entries[index];
  if (stored === undefined) {
    return state;
  }
  const entry =
    command.entry === undefined
      ? stored
      : Object.freeze({ ...command.entry, key: command.key });
  const surfaces = new Draft(state.surfaces);
  for (const slot of slotNames(state.kinds)) {
    // Saved entries may hold an empty stack as nothing: each slot takes the form its kind holds.
    const committed = committedAs(
      state.kinds[slot] ?? "single",
      entryCommitted(entry, slot)
    );
    const current = slotOf(state, slot);
    if (!identical(current.committed, committed) || current.pending !== null) {
      surfaces.set(slot, { committed, pending: null });
    }
  }
  const merged =
    entry.tiles === undefined
      ? state.tiles
      : { ...state.tiles, ...entry.tiles };
  const tiles = sameFocus(merged, state.tiles) ? state.tiles : merged;
  const next: History =
    entry === stored && index === history.index
      ? history
      : { entries: history.entries.with(index, entry), index };
  if (
    surfaces.done() === state.surfaces &&
    next === history &&
    tiles === state.tiles
  ) {
    return state;
  }
  return commit(
    state,
    {
      cause: causeOfStep(history.index, index),
      record: { history: next, kind: "present" },
      surfaces: surfaces.done(),
      swap: false,
      tiles,
    },
    context
  );
};

const pruneHistory = (
  state: CanonicalState,
  command: Command<"prune-history">
): CanonicalState => {
  const history = pruneEntries(
    state.history,
    new Set(command.drop),
    state.kinds
  );
  return history === state.history ? state : { ...state, history };
};

const focusTiles = (
  state: CanonicalState,
  command: Command<"tiles">,
  context: ReduceContext
): CanonicalState =>
  sameFocus(command.tiles, state.tiles)
    ? state
    : commit(
        state,
        {
          record: { kind: "tiles", mode: command.history },
          surfaces: state.surfaces,
          swap: true,
          tiles: command.tiles,
        },
        context
      );

const retargetFocus = (
  focus: TilesFocus,
  command: Command<"retarget-tiles">
): TilesFocus => {
  const draft = new Draft(focus);
  for (const [tileset, tileFocus] of Object.entries(focus)) {
    if (
      tileFocus.tab === command.from &&
      (command.tilesets === undefined || command.tilesets.includes(tileset))
    ) {
      draft.set(tileset, { ...tileFocus, tab: command.to });
    }
  }
  return draft.done();
};

const retargetTiles = (
  state: CanonicalState,
  command: Command<"retarget-tiles">
): CanonicalState => {
  let changed = false;
  const entries = state.history.entries.map((entry) => {
    if (entry.tiles === undefined) {
      return entry;
    }
    const focus = retargetFocus(entry.tiles, command);
    if (focus === entry.tiles) {
      return entry;
    }
    changed = true;
    return Object.freeze({ ...entry, tiles: focus });
  });
  const focus = retargetFocus(state.tiles, command);
  if (!changed && focus === state.tiles) {
    return state;
  }
  return {
    ...state,
    history: changed ? { entries, index: state.history.index } : state.history,
    tiles: focus,
  };
};

const installHistory = (
  state: CanonicalState,
  command: Command<"install-history">
): CanonicalState => {
  if (command.entries.length === 0) {
    return state;
  }
  const installed = {
    ...state,
    ...installEntries(state, command.entries, command.index),
  };
  const loaded = command.follow;
  if (loaded === undefined) {
    return installed;
  }
  const rows = Object.fromEntries(
    followersOf(state.kinds).map(([follower]) => [
      follower,
      mergeRows(loaded[follower] ?? noRows, state.follow[follower] ?? noRows),
    ])
  );
  return { ...installed, follow: { ...state.follow, ...rows } };
};

const rekey = (
  state: CanonicalState,
  command: Command<"rekey">
): CanonicalState => {
  const rows = state.follow[command.surface];
  if (rows === undefined) {
    return state;
  }
  const moved = rekeyRows(
    rows,
    command,
    state.followKeys[command.surface] ?? null
  );
  return moved === rows
    ? state
    : { ...state, follow: { ...state.follow, [command.surface]: moved } };
};

/** Unmounts every retained recent: each slot that keeps any starts over empty. */
const forgetRecent = (state: CanonicalState): CanonicalState => {
  const recent = new Draft(state.recent);
  for (const [slot, links] of Object.entries(state.recent)) {
    if (links.length > 0) {
      recent.set(slot, noRecent);
    }
  }
  const forgotten = recent.done();
  return forgotten === state.recent ? state : { ...state, recent: forgotten };
};

const apply = (
  state: CanonicalState,
  command: NavigationCommand,
  context: ReduceContext
): CanonicalState => {
  switch (command.kind) {
    case "open-pending": {
      return openPending(state, command);
    }
    case "cancel-pending": {
      return cancelPending(state, command);
    }
    case "open": {
      return open(state, command, context);
    }
    case "push": {
      return push(state, command, context);
    }
    case "pop": {
      return pop(state, command, context);
    }
    case "close": {
      return close(state, command, context);
    }
    case "present": {
      return present(state, command, context);
    }
    case "prune-history": {
      return pruneHistory(state, command);
    }
    case "tiles": {
      return focusTiles(state, command, context);
    }
    case "retarget-tiles": {
      return retargetTiles(state, command);
    }
    case "install-history": {
      return installHistory(state, command);
    }
    case "rekey": {
      return rekey(state, command);
    }
    case "forget-recent": {
      return forgetRecent(state);
    }
    default: {
      // Commands also arrive from untyped callers (devtools, tests); anything unknown is a programming error.
      const unknown: { readonly kind?: unknown } = command;
      throw new TypeError(
        `Unknown navigation command "${String(unknown.kind)}"`
      );
    }
  }
};

/** Bumps the revision of every slot whose committed links changed or whose pending open cleared. */
const withRevisions = (
  previous: CanonicalState,
  next: CanonicalState
): CanonicalState => {
  const revisions = new Draft(next.revisions);
  for (const slot of slotNames(next.kinds)) {
    const before = slotOf(previous, slot);
    const after = slotOf(next, slot);
    if (
      before.committed !== after.committed ||
      (before.pending !== null && after.pending === null)
    ) {
      revisions.set(slot, (previous.revisions[slot] ?? 0) + 1);
    }
  }
  const done = revisions.done();
  return done === next.revisions ? next : { ...next, revisions: done };
};

/** The next canonical state; the same object when the command changes nothing. */
export const reduce = (
  state: CanonicalState,
  command: NavigationCommand,
  context: ReduceContext
): CanonicalState => {
  const next = apply(state, command, context);
  return next === state ? state : withRevisions(state, next);
};

import type { Unsubscribe } from "@usespice/core";

import { followersOf, slotNames } from "@/catalog/surfaces";
import type { Surfaces } from "@/catalog/surfaces";
import type { Committed } from "@/state/committed";
import { noRows } from "@/state/follow";
import { createEntry, historyKey } from "@/state/history";
import { presentState } from "@/state/presented";
import type { PresentedState } from "@/state/presented";
import { noRecent } from "@/state/recent";
import { reduce } from "@/state/reducer";
import type { ReduceContext } from "@/state/reducer";
import { transitionTypes } from "@/state/transition-types";
import type { CanonicalState, NavigationCommand } from "@/state/types";

export type DispatchKind = "default" | "transition";

/**
 * What subscribers hear: a default commit carries its command; a transition commit carries the view-transition
 * types React should tag it with.
 */
export type NavigationEvent =
  | { readonly kind: "default"; readonly command: NavigationCommand }
  | { readonly kind: "transition"; readonly types: readonly string[] };

export interface NavigationStore<S extends Surfaces = Surfaces> {
  readonly getState: () => PresentedState<S>;
  readonly getCanonicalSnapshot: () => CanonicalState;
  /** The state `command` would produce, without committing it. */
  readonly preview: (command: NavigationCommand) => CanonicalState;
  readonly dispatch: (command: NavigationCommand, kind?: DispatchKind) => void;
  readonly subscribe: (
    listener: (event: NavigationEvent) => void
  ) => Unsubscribe;
}

const initialState = (
  kinds: Surfaces,
  idle: Readonly<Record<string, Committed>>,
  context: ReduceContext
): CanonicalState => {
  const slots = slotNames(kinds);
  const state: CanonicalState = {
    cause: "boot",
    follow: Object.fromEntries(
      followersOf(kinds).map(([follower]) => [follower, noRows])
    ),
    followKeys: {},
    history: {
      entries: [createEntry(historyKey(0), idle, undefined, undefined)],
      index: 0,
    },
    idle,
    kinds,
    nextHistoryKey: 1,
    recent: Object.fromEntries(slots.map((slot) => [slot, noRecent])),
    revisions: {},
    surfaces: Object.fromEntries(
      slots.map((slot) => [
        slot,
        { committed: idle[slot] ?? null, pending: null },
      ])
    ),
    tiles: {},
  };
  return {
    ...state,
    followKeys: Object.fromEntries(
      followersOf(kinds).map(([follower]) => [
        follower,
        context.keyOf(follower, state),
      ])
    ),
  };
};

/** The navigation reducer behind a subscribable store; every slot starts at its idle (index) content. */
export const createNavigationStore = (
  kinds: Surfaces,
  idle: Readonly<Record<string, Committed>>,
  context: ReduceContext
): NavigationStore => {
  let state = initialState(kinds, idle, context);
  let presented = presentState(state, null);
  const listeners = new Set<(event: NavigationEvent) => void>();
  return {
    dispatch: (command, kind = "default") => {
      const next = reduce(state, command, context);
      if (next === state) {
        return;
      }
      const event: NavigationEvent =
        kind === "transition"
          ? { kind, types: transitionTypes(state, command, next) }
          : { command, kind };
      state = next;
      presented = presentState(state, presented);
      // A snapshot: a listener added while this event goes out hears the next one, not this one.
      // oxlint-disable-next-line unicorn/no-useless-spread -- the copy is the snapshot
      for (const listener of [...listeners]) {
        listener(event);
      }
    },
    getCanonicalSnapshot: () => state,
    getState: () => presented,
    preview: (command) => reduce(state, command, context),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

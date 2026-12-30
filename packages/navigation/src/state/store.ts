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

type Listener = (event: NavigationEvent, state: CanonicalState) => void;

export interface NavigationStore<S extends Surfaces = Surfaces> {
  readonly getState: () => PresentedState<S>;
  readonly getCanonicalSnapshot: () => CanonicalState;
  /** The state `command` would produce, without committing it. */
  readonly preview: (command: NavigationCommand) => CanonicalState;
  /**
   * Commits `command` at once. Listeners hear events in dispatch order: a dispatch made by a listener is delivered
   * after the event that listener is hearing.
   */
  readonly dispatch: (command: NavigationCommand, kind?: DispatchKind) => void;
  /** Receives the state of each commit, even if a listener has already dispatched again. */
  readonly subscribe: (listener: Listener) => Unsubscribe;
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

/**
 * The navigation reducer behind a subscribable store; every slot starts at its idle (index) content. `onCommit` runs
 * within each dispatch, also one made by a listener, before anyone hears its event.
 */
export const createNavigationStore = (
  kinds: Surfaces,
  idle: Readonly<Record<string, Committed>>,
  context: ReduceContext,
  onCommit?: (kind: DispatchKind) => void
): NavigationStore => {
  let state = initialState(kinds, idle, context);
  let presented = presentState(state, null);
  const listeners = new Set<Listener>();
  // What is still to deliver, each event with the listeners subscribed when it was dispatched.
  const queue: {
    readonly event: NavigationEvent;
    readonly snapshot: CanonicalState;
    readonly audience: readonly Listener[];
  }[] = [];
  let delivering = false;
  let failures: unknown[] = [];
  const run = (step: () => void) => {
    try {
      step();
    } catch (error) {
      failures.push(error);
    }
  };

  /**
   * Tells `onCommit` about a commit, then delivers the queue, including what is added to it meanwhile. A dispatch made
   * during that leaves its event to the dispatch already delivering, which also throws the first error of all of
   * them, once everything is delivered.
   */
  const deliver = (kind: DispatchKind): void => {
    const nested = delivering;
    delivering = true;
    run(() => onCommit?.(kind));
    if (nested) {
      return;
    }
    for (const { audience, event, snapshot } of queue) {
      for (const listener of audience) {
        if (listeners.has(listener)) {
          run(() => listener(event, snapshot));
        }
      }
    }
    const thrown = failures;
    queue.length = 0;
    failures = [];
    delivering = false;
    if (thrown.length > 0) {
      throw thrown[0];
    }
  };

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
      queue.push({ audience: [...listeners], event, snapshot: state });
      deliver(kind);
    },
    getCanonicalSnapshot: () => state,
    getState: () => presented,
    preview: (command) => reduce(state, command, context),
    subscribe: (listener) => {
      // Its own function per subscription: one added again must not hear what was queued before.
      const subscribed: Listener = (event, snapshot) =>
        listener(event, snapshot);
      listeners.add(subscribed);
      return () => {
        listeners.delete(subscribed);
      };
    },
  };
};

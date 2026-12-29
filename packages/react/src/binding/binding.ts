import type { CommitKind, ReadableStore, Unsubscribe } from "@usespice/core";

import { fanOutFor } from "@/binding/fan-out";
import type { FanOut, Receiver } from "@/binding/fan-out";
import { evaluate, release, show } from "@/binding/shown";
import type { Cell, Equality, Selector, Shown } from "@/binding/shown";
import type { Target } from "@/binding/source";

/**
 * One component's subscription. The fan-out delivers commits here outside render; a delivery re-reads and
 * re-selects, and sets React state only when the selection changed. Default commits set it urgently, transition
 * commits inside the fan-out's `startTransition`.
 *
 * It also decides how long snapshots live. React keeps a component's previous state and effects alive next to the
 * current ones, so only cells hold a snapshot, and a cell gives it up as soon as no render can need it: an equal
 * delivery moves the last cell on in place, and a commit releases the cells before it.
 */
export class Binding implements Receiver {
  readonly #setCell: (cell: Cell) => void;
  // The last cell given to React, which deliveries compare against. The earlier ones React may still render are the
  // committed one and those waiting in its queue, oldest first.
  #last: Cell | null = null;
  readonly #earlier: Cell[] = [];
  #target: Target | null = null;
  #selector: Selector | undefined;
  #equals: Equality | undefined;
  // The last cell waits for a transition.
  #transitionPending = false;
  // The committed render left out a transition that its selector would show differently.
  #leftBehind = false;

  constructor(setCell: (cell: Cell) => void) {
    this.#setCell = setCell;
  }

  /** Insertion effect: holdable stores join the fan-out at the earliest point after commit, so no publish is missed. */
  hold(store: ReadableStore<unknown>): Unsubscribe | undefined {
    const fanOut = fanOutFor(store);
    return fanOut.holdable ? fanOut.join(this) : undefined;
  }

  /**
   * Insertion effect, so it also runs in hidden Activity trees (and must not set state): React committed a render that
   * showed `shown` from `cell` at `version`, with `state` as its state. That is the baseline for deliveries from here.
   */
  commit(
    target: Target,
    selector: Selector | undefined,
    equals: Equality | undefined,
    state: Cell,
    cell: Cell,
    version: number,
    shown: Shown
  ): void {
    this.#target = target;
    this.#selector = selector;
    this.#equals = equals;
    if (cell !== state) {
      // The render read the store afresh. React's state takes that over, and cells still in its queue are out of date.
      if (this.#last !== null) {
        this.#earlier.push(this.#last);
      }
      this.#release(this.#earlier.length);
      this.#last = state;
      state.now = cell.now;
      release(cell);
    } else if (this.#last === null) {
      this.#last = state;
    } else {
      // React applies a state queue in order, so it never goes back to a cell before the committed one.
      const older =
        state === this.#last
          ? this.#earlier.length
          : this.#earlier.indexOf(state);
      if (older > 0) {
        this.#release(older);
        fanOutFor(state.now.store).land(version);
      }
    }
    if (state === this.#last) {
      this.#transitionPending = false;
    }
    if (state.ahead?.version === version) {
      state.now = state.ahead;
      state.ahead = null;
    }
    const { ahead, now } = state;
    // A delivery may have moved the cell on after this render, compared with the previous selector only.
    const latest =
      now.version === version ? shown : show(now, selector, equals, shown);
    state.now = { ...now, shown: latest };
    if (ahead !== null) {
      const next = show(ahead, selector, equals, latest);
      this.#leftBehind = next.result !== latest.result;
      state.ahead = this.#leftBehind ? null : { ...ahead, shown: next };
    }
  }

  /** Layout effect: asks for another render when this one showed less than was delivered. */
  catchUp(state: Cell, shown: Shown): void {
    if (state !== this.#last) {
      // A newer cell is waiting, and its render selects again.
      return;
    }
    if (shown.result !== state.now.shown.result) {
      this.#render({ ...state }, "default");
    } else if (this.#leftBehind) {
      const fanOut = fanOutFor(state.now.store);
      if (fanOut.isPast(state.now.version)) {
        // A transition landed with this commit.
        this.deliver(fanOut, "default");
      } else {
        // Every reader takes part, because React commits transitions together only if they share a component's state.
        fanOut.deliverTransition();
      }
    }
  }

  /**
   * Passive effect: demand exists only while passive effects are mounted (hidden Activity trees keep their commit
   * hold but stop observing). Plain stores have no hold, so they subscribe here, and every (re)observe catches up
   * on writes it missed by comparing versions.
   */
  observe(store: ReadableStore<unknown>): Unsubscribe {
    const fanOut = fanOutFor(store);
    const leave = fanOut.holdable ? null : fanOut.join(this);
    const stopObserving = fanOut.observe();
    const newest = this.#last?.ahead ?? this.#last?.now;
    if (store.version() !== newest?.version) {
      this.deliver(fanOut, "default");
    }
    return () => {
      stopObserving();
      leave?.();
    };
  }

  deliver(fanOut: FanOut, kind: CommitKind): boolean {
    const target = this.#target;
    const last = this.#last;
    // Before its first commit a binding has nothing to compare against.
    if (target === null || last?.now.store !== fanOut.store) {
      return false;
    }
    this.#leftBehind = false;
    if (last.ahead !== null && fanOut.isPast(last.now.version)) {
      last.now = last.ahead;
    }
    last.ahead = null;
    const { now } = last;
    const next = evaluate(target, this.#selector, this.#equals, now.shown);
    if (next.shown.result !== now.shown.result) {
      this.#render({ ahead: null, now: next }, kind);
      return true;
    }
    if (kind === "transition") {
      last.ahead = next;
    } else {
      last.now = next;
    }
    if (this.#transitionPending) {
      // Ask again for the cell that waits: an urgent delivery must show now, and another transition must land together
      // with the ones before it.
      this.#render(last, kind);
    }
    return false;
  }

  #render(cell: Cell, kind: CommitKind): void {
    if (this.#last !== null && this.#last !== cell) {
      this.#earlier.push(this.#last);
    }
    this.#last = cell;
    this.#transitionPending = kind === "transition";
    this.#setCell(cell);
  }

  #release(count: number): void {
    for (const cell of this.#earlier.splice(0, count)) {
      release(cell);
    }
  }
}

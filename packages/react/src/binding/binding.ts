import type { CommitKind, ReadableStore, Unsubscribe } from "@usespice/core";

import { fanOutFor } from "@/binding/fan-out";
import type { Receiver } from "@/binding/fan-out";
import { evaluate, moveOn, release, show } from "@/binding/shown";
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
  // The cells React may still render, oldest first: the committed one, then those waiting in its queue. Deliveries
  // compare against the last one.
  readonly #cells: Cell[] = [];
  #target: Target | null = null;
  #selector: Selector | undefined;
  #equals: Equality | undefined;
  // The last cell waits for a transition.
  #transitionPending = false;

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
      this.#release(this.#cells.length);
      moveOn(state, cell);
      release(cell);
    }
    const committed = this.#cells.indexOf(state);
    if (committed === -1) {
      this.#cells.push(state);
    } else {
      // React applies a state queue in order, so it never goes back to a cell before the committed one.
      this.#release(committed);
    }
    if (state === this.#cells.at(-1)) {
      this.#transitionPending = false;
    }
    // A delivery may have moved the cell on after this render, compared with the previous selector only.
    state.shown =
      state.version === version ? shown : show(state, selector, equals, shown);
  }

  /** Layout effect: renders again when the cell moved on to something this render did not show. */
  catchUp(state: Cell, shown: Shown): void {
    // When a newer cell is waiting, its render selects again anyway.
    if (state === this.#cells.at(-1) && state.shown.result !== shown.result) {
      const again = { ...state };
      this.#cells.push(again);
      this.#render(again, "default");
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
    if (store.version() !== this.#cells.at(-1)?.version) {
      this.deliver(store, "default");
    }
    return () => {
      stopObserving();
      leave?.();
    };
  }

  deliver(store: ReadableStore<unknown>, kind: CommitKind): void {
    const target = this.#target;
    const last = this.#cells.at(-1);
    // Before its first commit a binding has nothing to compare against.
    if (target === null || last?.store !== store) {
      return;
    }
    const next = evaluate(target, this.#selector, this.#equals, last.shown);
    if (next.shown.result !== last.shown.result) {
      this.#cells.push(next);
      this.#render(next, kind);
      return;
    }
    moveOn(last, next);
    if (this.#transitionPending) {
      // Ask again for the cell that waits: an urgent delivery shows it now, another transition lands together with it.
      this.#render(last, kind);
    }
  }

  #render(cell: Cell, kind: CommitKind): void {
    this.#transitionPending = kind === "transition";
    this.#setCell(cell);
  }

  #release(count: number): void {
    for (const cell of this.#cells.splice(0, count)) {
      release(cell);
    }
  }
}

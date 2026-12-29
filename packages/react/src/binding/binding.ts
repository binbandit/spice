import type { CommitKind, ReadableStore, Unsubscribe } from "@usespice/core";

import { fanOutFor } from "@/binding/fan-out";
import type { Receiver } from "@/binding/fan-out";
import { advance, evaluate, keepEqual, release, show } from "@/binding/shown";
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
   * Insertion effect, which unlike a layout effect also runs in hidden Activity trees: `cell` is the committed state.
   * React applies a state queue in order, so no later render goes back to a cell before it.
   */
  land(cell: Cell): void {
    const landed = this.#cells.indexOf(cell);
    if (landed === -1) {
      // The first commit: the cell came from `useState`, not from a delivery.
      this.#cells.push(cell);
      return;
    }
    for (const older of this.#cells.splice(0, landed)) {
      release(older);
    }
    if (cell === this.#cells.at(-1)) {
      this.#transitionPending = false;
    }
  }

  /** Layout effect: what this commit rendered (`shown`, from `cell`) becomes the baseline for deliveries. */
  settle(
    target: Target,
    selector: Selector | undefined,
    equals: Equality | undefined,
    state: Cell,
    cell: Cell,
    shown: Shown
  ): void {
    this.#target = target;
    this.#selector = selector;
    this.#equals = equals;
    if (cell !== state) {
      // The store changed, so this render read the new one. React's state follows it from here.
      this.#present(cell, "default");
      return;
    }
    if (shown.version === cell.version) {
      cell.shown = shown;
      return;
    }
    // A delivery moved the cell on between this render and its layout, compared with the previous selector only. When a
    // newer cell is already waiting, its render selects again anyway.
    const latest = show(cell, selector, equals);
    const kept = keepEqual(shown, latest, equals);
    if (kept !== null) {
      cell.shown = kept;
    } else if (cell === this.#cells.at(-1)) {
      this.#present({ ...cell, shown: latest }, "default");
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
    // Before its first layout effect a binding has not committed anything to compare against.
    if (target === null || last?.store !== store) {
      return;
    }
    const next = evaluate(target, this.#selector);
    // Confirm even an equal selection when a transition is pending so an urgent render sees the newer version.
    if (this.#transitionPending || !advance(last, next, this.#equals)) {
      this.#present(next, kind);
    }
  }

  #present(next: Cell, kind: CommitKind): void {
    this.#cells.push(next);
    this.#transitionPending = kind === "transition";
    this.#setCell(next);
  }
}

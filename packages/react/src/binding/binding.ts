import type { CommitKind, ReadableStore, Unsubscribe } from "@usespice/core";

import { fanOutFor } from "@/binding/fan-out";
import type { Receiver } from "@/binding/fan-out";
import { evaluate } from "@/binding/shown";
import type { Equality, Selector, Shown } from "@/binding/shown";
import { storeOf } from "@/binding/source";
import type { Target } from "@/binding/source";

/**
 * One component's subscription. The fan-out delivers commits here outside render; a delivery re-reads and
 * re-selects, and sets React state only when the selection changed. Default commits set it urgently, transition
 * commits inside the fan-out's `startTransition`.
 */
export class Binding implements Receiver {
  readonly #setCell: (shown: Shown) => void;
  // The last cell handed to React (it may still be waiting in a transition); set by the first layout effect.
  #enqueued: Shown | null = null;
  #target: Target | null = null;
  #selector: Selector | undefined;
  #equals: Equality | undefined;
  #transitionPending = false;

  constructor(setCell: (shown: Shown) => void) {
    this.#setCell = setCell;
  }

  /** Insertion effect: holdable stores join the fan-out at the earliest point after commit, so no publish is missed. */
  hold(store: ReadableStore<unknown>): Unsubscribe | undefined {
    const fanOut = fanOutFor(store);
    return fanOut.holdable ? fanOut.join(this) : undefined;
  }

  /** Layout effect: what this commit rendered becomes the baseline for deliveries. */
  settle(
    target: Target,
    selector: Selector | undefined,
    equals: Equality | undefined,
    cell: Shown,
    rendered: Shown
  ): void {
    this.#target = target;
    this.#selector = selector;
    this.#equals = equals;
    this.#enqueued ??= cell;
    if (rendered === cell) {
      if (cell === this.#enqueued) {
        this.#transitionPending = false;
      }
      return;
    }
    this.#enqueued = rendered;
    // A store switch read fresh during render; put that read in state so later renders stop re-reading.
    if (rendered.store !== cell.store) {
      this.#setCell(rendered);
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
    if (store.version() !== this.#enqueued?.version) {
      this.deliver(store, "default");
    }
    return () => {
      stopObserving();
      leave?.();
    };
  }

  deliver(store: ReadableStore<unknown>, kind: CommitKind): void {
    const target = this.#target;
    const enqueued = this.#enqueued;
    // Before its first layout effect a binding has not committed anything to compare against.
    if (target === null || enqueued === null || storeOf(target) !== store) {
      return;
    }
    const next = evaluate(target, this.#selector, this.#equals, enqueued);
    if (next === enqueued) {
      // Equal selection: no render, unless a transition still carries it. Re-setting the same cell then lets an
      // urgent render show it already (never an older value), or joins it to the newer transition.
      if (this.#transitionPending) {
        this.#setCell(next);
        this.#transitionPending = kind === "transition";
      }
      return;
    }
    this.#enqueued = next;
    this.#transitionPending = kind === "transition";
    this.#setCell(next);
  }
}

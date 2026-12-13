import type { CommitKind, ReadableStore, Unsubscribe } from "@usespice/core";

import { fanOutFor } from "@/binding/fan-out";
import type { Receiver } from "@/binding/fan-out";
import { evaluate, rebase, sameSelection } from "@/binding/shown";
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
  // Latest equal delivery. It belongs to the subscription, never to a speculative render.
  #skipped: Shown | null = null;
  #target: Target | null = null;
  #selector: Selector | undefined;
  #equals: Equality | undefined;
  #transitionPending = false;

  constructor(setCell: (shown: Shown) => void) {
    this.#setCell = setCell;
  }

  /**
   * A new selector may require a field that only exists in the skipped snapshot. Read it without
   * changing the subscription's baseline until React commits this render.
   */
  forRender(
    cell: Shown,
    target: Target,
    selector: Selector | undefined,
    equals: Equality | undefined
  ): Shown {
    if (cell.store !== storeOf(target)) {
      return evaluate(target, selector);
    }
    let latest = cell;
    let baseline = cell;
    const skipped = this.#skipped;
    const enqueued = this.#enqueued;
    if (
      skipped !== null &&
      skipped.store === cell.store &&
      enqueued?.version === cell.version
    ) {
      latest = skipped;
      baseline = enqueued;
    }
    if (latest.selector === selector) {
      return baseline;
    }
    const next = rebase(latest, target, selector);
    return sameSelection(baseline, next, equals) ? baseline : next;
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
    if (rendered.store !== cell.store) {
      // A store switch read fresh during render. Forget all deliveries for the old store.
      this.#present(rendered, "default");
      return;
    }
    const skipped = this.#skipped;
    if (skipped !== null && skipped.selector !== selector) {
      // Use the render's selection if still current. Another delivery may have landed before layout.
      const next =
        rendered.version === skipped.version && rendered.selector === selector
          ? rendered
          : rebase(skipped, target, selector);
      if (
        rendered.version !== cell.version ||
        !sameSelection(rendered, next, equals)
      ) {
        this.#present(next, "default");
        return;
      }
      this.#skipped = next;
    }
    if (this.#enqueued === null || this.#enqueued.version === cell.version) {
      this.#enqueued = rendered;
      this.#transitionPending = false;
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
    if (store.version() !== (this.#skipped ?? this.#enqueued)?.version) {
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
    const next = evaluate(target, this.#selector);
    if (
      sameSelection(enqueued, next, this.#equals) &&
      !this.#transitionPending
    ) {
      this.#skipped = next;
      return;
    }
    // Confirm even an equal selection when a transition is pending so an urgent render sees the newer version.
    this.#present(next, kind);
  }

  #present(next: Shown, kind: CommitKind): void {
    this.#skipped = null;
    this.#enqueued = next;
    this.#transitionPending = kind === "transition";
    this.#setCell(next);
  }
}

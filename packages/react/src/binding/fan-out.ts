import { isHoldableStore } from "@usespice/core";
import type {
  Commit,
  CommitKind,
  ReadableStore,
  Unsubscribe,
} from "@usespice/core";
import { startTransition } from "react";

export interface Receiver {
  /** Returns whether the selection changed, so that React has to render. */
  readonly deliver: (fanOut: FanOut, kind: CommitKind) => boolean;
}

/**
 * One commit subscription and one observation per store, shared by every binding that reads it. A transition
 * commit is delivered to all of them inside one `startTransition`.
 */
export class FanOut {
  readonly store: ReadableStore<unknown>;
  readonly #receivers = new Set<Receiver>();
  #release: Unsubscribe | null = null;
  #observers = 0;
  #observation: Unsubscribe | null = null;
  // The newest version a reader asked React to show in a transition, and the newest one React committed for a reader.
  #requested = 0;
  #landed = 0;

  constructor(store: ReadableStore<unknown>) {
    this.store = store;
  }

  get holdable(): boolean {
    return isHoldableStore(this.store);
  }

  /**
   * Whether a render may go past `version`: a newer one is on screen already, or no reader waits for a transition, whose
   * data an urgent render must not show.
   */
  isPast(version: number): boolean {
    return this.#landed > version || this.#landed >= this.#requested;
  }

  land(version: number): void {
    this.#landed = Math.max(this.#landed, version);
  }

  /** Holdable stores are joined through `holdCommits` (no demand); others through `subscribeCommits`. */
  join(receiver: Receiver): Unsubscribe {
    this.#receivers.add(receiver);
    if (this.#receivers.size === 1) {
      const { store } = this;
      this.#release = isHoldableStore(store)
        ? store.holdCommits(this.#onCommit)
        : store.subscribeCommits(this.#onCommit);
    }
    return () => {
      if (this.#receivers.delete(receiver) && this.#receivers.size === 0) {
        this.#release?.();
        this.#release = null;
      }
    };
  }

  /** Counts a binding whose passive effects are mounted; the first one creates demand on the store. */
  observe(): Unsubscribe {
    this.#observers += 1;
    const { store } = this;
    if (this.#observers === 1 && isHoldableStore(store)) {
      this.#observation = store.observeWork();
    }
    let observing = true;
    return () => {
      if (!observing) {
        return;
      }
      observing = false;
      this.#observers -= 1;
      if (this.#observers === 0) {
        this.#observation?.();
        this.#observation = null;
      }
    };
  }

  /** Delivers the store's current value to every reader in one transition. */
  deliverTransition(): void {
    startTransition(() => {
      if (this.#deliver("transition")) {
        this.#requested = this.store.version();
      }
    });
  }

  readonly #onCommit = (commit: Commit): void => {
    if (commit.kind === "transition") {
      this.deliverTransition();
    } else {
      this.#deliver("default");
    }
  };

  #deliver(kind: CommitKind): boolean {
    let rendering = false;
    for (const receiver of this.#receivers) {
      rendering = receiver.deliver(this, kind) || rendering;
    }
    return rendering;
  }
}

const fanOuts = new WeakMap<ReadableStore<unknown>, FanOut>();

export const fanOutFor = (store: ReadableStore<unknown>): FanOut => {
  let fanOut = fanOuts.get(store);
  if (fanOut === undefined) {
    fanOut = new FanOut(store);
    fanOuts.set(store, fanOut);
  }
  return fanOut;
};

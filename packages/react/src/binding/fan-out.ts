import { isHoldableStore } from "@usespice/core";
import type {
  Commit,
  CommitKind,
  ReadableStore,
  Unsubscribe,
} from "@usespice/core";
import { startTransition } from "react";

export interface Receiver {
  readonly deliver: (store: ReadableStore<unknown>, kind: CommitKind) => void;
}

/**
 * One commit subscription and one observation per store, shared by every binding that reads it. A transition
 * commit is delivered to all of them inside one `startTransition`.
 */
export class FanOut {
  readonly #store: ReadableStore<unknown>;
  readonly #receivers = new Set<Receiver>();
  #release: Unsubscribe | null = null;
  #observers = 0;
  #observation: Unsubscribe | null = null;

  constructor(store: ReadableStore<unknown>) {
    this.#store = store;
  }

  get holdable(): boolean {
    return isHoldableStore(this.#store);
  }

  /** Holdable stores are joined through `holdCommits` (no demand); others through `subscribeCommits`. */
  join(receiver: Receiver): Unsubscribe {
    this.#receivers.add(receiver);
    if (this.#receivers.size === 1) {
      const store = this.#store;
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
    const store = this.#store;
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

  readonly #onCommit = (commit: Commit): void => {
    if (commit.kind === "transition") {
      startTransition(this.#deliverTransition);
    } else {
      this.#deliver("default");
    }
  };

  readonly #deliverTransition = (): void => {
    this.#deliver("transition");
  };

  #deliver(kind: CommitKind): void {
    for (const receiver of this.#receivers) {
      receiver.deliver(this.#store, kind);
    }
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

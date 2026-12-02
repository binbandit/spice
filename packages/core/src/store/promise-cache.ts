import { brandedSymbol } from "@/brand";
import { Thenable } from "@/store/thenable";
import type { SuspenseThenable } from "@/store/thenable";

const nothing: unique symbol = Symbol(brandedSymbol("promiseCache.nothing"));

/**
 * The thenable a resource hands to Suspense: fulfilled with the snapshot to show (the current settled one, or the
 * last one while a reload with a previous value runs), or pending until the next settle when there is nothing to
 * show. Identities are stable between settles, so React sees one thenable per wait.
 */
export class PromiseCache<T> {
  #shown: T | typeof nothing = nothing;
  #fulfilled: Thenable<T> | null = null;
  #pending: Thenable<T> | null = null;

  /** `start` runs when a new wait begins (it should load). */
  current(start: () => void): SuspenseThenable<T> {
    if (this.#pending !== null) {
      return this.#pending;
    }
    const shown = this.#shown;
    if (shown !== nothing) {
      if (this.#fulfilled === null) {
        this.#fulfilled = new Thenable();
        this.#fulfilled.fulfil(shown);
      }
      return this.#fulfilled;
    }
    const pending = new Thenable<T>();
    this.#pending = pending;
    start();
    return pending;
  }

  settle(value: T): void {
    const pending = this.#pending;
    if (pending !== null) {
      this.#pending = null;
      pending.fulfil(value);
      this.#shown = value;
      this.#fulfilled = pending;
      return;
    }
    if (!Object.is(this.#shown, value)) {
      this.#shown = value;
      this.#fulfilled = null;
    }
  }

  /** Nothing is left to show: the next `current` waits for a settle. */
  forget(): void {
    this.#shown = nothing;
    this.#fulfilled = null;
  }
}

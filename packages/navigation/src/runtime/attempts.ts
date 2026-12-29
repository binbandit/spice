import { Attempt } from "@/runtime/attempt";

export interface AttemptOptions {
  /** The key of the history entry a restore is heading to. */
  readonly destination?: string;
  /** Aborts once another navigation supersedes this one: all of its attempts share it, one per redirect it follows. */
  readonly visit?: AbortController | undefined;
}

export class Attempts {
  readonly #live = new Set<Attempt>();
  #tickets = 0;

  /** The key of the history entry the pending restore is heading to, or null. Restores share keys: one at most. */
  get destination(): string | null {
    for (const { current, destination } of this.#live) {
      if (current && destination !== null) {
        return destination;
      }
    }
    return null;
  }

  /**
   * Starts a navigation over `keys`, superseding every live one that shares a key. What hears of that (an abort
   * listener) can start a navigation itself: that one is newer, so the attempt returned here may be superseded
   * already.
   */
  begin(
    keys: readonly string[],
    { destination, visit }: AttemptOptions = {}
  ): Attempt {
    const older = [...this.#live].filter((attempt) =>
      attempt.keys.some((key) => keys.includes(key))
    );
    this.#tickets += 1;
    const attempt = new Attempt(
      this.#tickets,
      keys,
      destination ?? null,
      visit,
      (ended) => this.#live.delete(ended)
    );
    this.#live.add(attempt);
    for (const superseded of older) {
      superseded.supersede();
      if (superseded.visit !== visit) {
        superseded.visit?.abort();
      }
    }
    return attempt;
  }
}

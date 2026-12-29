import { Attempt } from "@/runtime/attempt";

export class Attempts {
  readonly #live = new Set<Attempt>();
  #tickets = 0;

  /** The key of the history entry the pending restore is heading to, or null. Restores share keys: one at most. */
  get destination(): string | null {
    for (const { destination } of this.#live) {
      if (destination !== null) {
        return destination;
      }
    }
    return null;
  }

  /** Starts a navigation over `keys`, superseding every live one that shares a key. */
  begin(keys: readonly string[], destination: string | null = null): Attempt {
    // Superseding removes an attempt from the set; a Set iteration tolerates that.
    for (const attempt of this.#live) {
      if (attempt.keys.some((key) => keys.includes(key))) {
        attempt.supersede();
      }
    }
    this.#tickets += 1;
    const attempt = new Attempt(this.#tickets, keys, destination, (ended) =>
      this.#live.delete(ended)
    );
    this.#live.add(attempt);
    return attempt;
  }
}

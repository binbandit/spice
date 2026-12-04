import { Attempt } from "@/runtime/attempt";

export class Attempts {
  readonly #live = new Set<Attempt>();
  #tickets = 0;

  /** Starts a navigation over `keys`, superseding every live one that shares a key. */
  begin(keys: readonly string[]): Attempt {
    // Superseding removes an attempt from the set; a Set iteration tolerates that.
    for (const attempt of this.#live) {
      if (attempt.keys.some((key) => keys.includes(key))) {
        attempt.supersede();
      }
    }
    this.#tickets += 1;
    const attempt = new Attempt(this.#tickets, keys, (ended) =>
      this.#live.delete(ended)
    );
    this.#live.add(attempt);
    return attempt;
  }
}

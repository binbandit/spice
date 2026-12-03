// Removals are stamped from one monotonic counter. A round compares stamps with the counter's value when it
// started, so it still calls a listener removed during the round and skips one removed before it.
let removals = 0;

interface Entry<A> {
  readonly listener: (argument: A) => void;
  removedAt: number;
}

/** Below this many removed entries, skipping them is cheaper than compacting the list. */
const COMPACT_FLOOR = 16;

/**
 * An append-only listener list with stamped removals: adding and removing are amortized O(1), a publish iterates
 * without copying, and a round only reaches the listeners that were attached when it started.
 */
export class ListenerList<A> {
  #entries: Entry<A>[] = [];
  #removed = 0;

  get size(): number {
    return this.#entries.length - this.#removed;
  }

  add(listener: (argument: A) => void): Entry<A> {
    const entry: Entry<A> = { listener, removedAt: 0 };
    this.#entries.push(entry);
    return entry;
  }

  /** False when the entry was already removed. */
  remove(entry: Entry<A>): boolean {
    if (entry.removedAt !== 0) {
      return false;
    }
    removals += 1;
    entry.removedAt = removals;
    this.#removed += 1;
    // A running round keeps the array it started with, so compacting into a new array is safe at any time.
    if (
      this.#removed >= COMPACT_FLOOR &&
      this.#removed * 2 >= this.#entries.length
    ) {
      this.#entries = this.#entries.filter((kept) => kept.removedAt === 0);
      this.#removed = 0;
    }
    return true;
  }

  /** Calls each listener of this round with `argument`, isolating failures; returns the first one. */
  notify(argument: A): { readonly error: unknown } | null {
    const startedAt = removals;
    const entries = this.#entries;
    // Listeners added during the round land past `end` and wait for the next one.
    const end = entries.length;
    let failure: { readonly error: unknown } | null = null;
    for (let index = 0; index < end; index += 1) {
      const entry = entries[index];
      if (
        entry !== undefined &&
        (entry.removedAt === 0 || entry.removedAt > startedAt)
      ) {
        try {
          entry.listener(argument);
        } catch (error) {
          failure ??= { error };
        }
      }
    }
    return failure;
  }
}

import type { BoundaryPolicy } from "@usespice/scheduling";

import { unobservedBoundary } from "@/store/boundaries";
import type { ObservedCleanup, Unsubscribe } from "@/store/types";

/**
 * Demand bookkeeping: `start` runs when the first observer arrives, and its cleanup runs one microtask after the
 * last observer leaves, only if nobody came back. The delay absorbs StrictMode's double effects and remounts, so a
 * component that re-subscribes in the same task never restarts the work.
 */
export class Observation {
  readonly #start: () => ObservedCleanup;
  readonly #boundary: BoundaryPolicy;
  #count = 0;
  #active = false;
  #cleanup: ObservedCleanup = undefined;
  #releaseArmed = false;
  #closed = false;
  // Releases of the observers that arrived while `start` ran; undone together if it throws.
  #starting: Unsubscribe[] | null = null;

  /** `boundary` is where the cleanup waits after the last observer leaves. */
  constructor(
    start: () => ObservedCleanup,
    boundary: BoundaryPolicy = unobservedBoundary
  ) {
    this.#start = start;
    this.#boundary = boundary;
  }

  get count(): number {
    return this.#count;
  }

  /** Counts one observer; `detach` undoes whatever the caller attached. The release is idempotent. */
  observe(detach: () => void): Unsubscribe {
    this.#count += 1;
    let released = false;
    const release = () => {
      if (released) {
        return;
      }
      released = true;
      detach();
      this.#count -= 1;
      if (this.#count === 0) {
        this.#armRelease();
      }
    };
    if (this.#starting !== null) {
      this.#starting.push(release);
    } else if (!(this.#active || this.#closed)) {
      this.#run(release);
    }
    return release;
  }

  /** Runs the cleanup now; a later observer starts again. */
  end(): void {
    if (!this.#active) {
      return;
    }
    this.#active = false;
    const cleanup = this.#cleanup;
    this.#cleanup = undefined;
    cleanup?.();
  }

  /** Ends observation for good (dispose): later observers are counted but never start anything. */
  close(): void {
    this.#closed = true;
    this.end();
  }

  #run(first: Unsubscribe): void {
    const starting = [first];
    this.#starting = starting;
    let cleanup: ObservedCleanup;
    try {
      cleanup = this.#start();
    } catch (error) {
      this.#starting = null;
      for (const release of starting) {
        release();
      }
      throw error;
    }
    this.#starting = null;
    this.#active = true;
    this.#cleanup = cleanup;
    if (this.#closed) {
      this.end();
    } else if (this.#count === 0) {
      this.#armRelease();
    }
  }

  #armRelease(): void {
    if (!this.#active || this.#releaseArmed) {
      return;
    }
    this.#releaseArmed = true;
    this.#boundary.arm(this.#releaseIfUnobserved);
  }

  readonly #releaseIfUnobserved = (): void => {
    this.#releaseArmed = false;
    if (this.#count === 0) {
      this.end();
    }
  };
}

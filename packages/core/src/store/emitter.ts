import type { Measures } from "@/devtools/measures";
import type { Commit, CommitKind, Unsubscribe } from "@/store/types";

const withoutOne = <T>(list: readonly T[], item: T): readonly T[] => {
  const index = list.indexOf(item);
  return index === -1 ? list : list.toSpliced(index, 1);
};

/**
 * Listener lists for one store. The lists are copy-on-write: subscribing or leaving replaces the array, so a
 * publish iterates the array it started with (listeners added or removed mid-publish wait for the next round)
 * without copying anything per publish.
 */
export class Emitter {
  readonly name: string;
  measures: Measures | null = null;
  #plain: readonly (() => void)[] = [];
  #commits: readonly ((commit: Commit) => void)[] = [];
  readonly #onHeld: ((held: boolean) => void) | null;

  /** `onHeld` hears the listener count leave and return to zero (derived stores switch push mode with it). */
  constructor(name: string, onHeld: ((held: boolean) => void) | null = null) {
    this.name = name;
    this.#onHeld = onHeld;
  }

  get listenerCount(): number {
    return this.#plain.length + this.#commits.length;
  }

  listen(listener: () => void): Unsubscribe {
    this.#plain = [...this.#plain, listener];
    try {
      this.#added();
    } catch (error) {
      // The caller gets no unsubscribe, so the listener must not stay attached.
      this.#plain = withoutOne(this.#plain, listener);
      this.#removed();
      throw error;
    }
    let attached = true;
    return () => {
      if (attached) {
        attached = false;
        this.#plain = withoutOne(this.#plain, listener);
        this.#removed();
      }
    };
  }

  listenCommits(listener: (commit: Commit) => void): Unsubscribe {
    this.#commits = [...this.#commits, listener];
    try {
      this.#added();
    } catch (error) {
      // The caller gets no unsubscribe, so the listener must not stay attached.
      this.#commits = withoutOne(this.#commits, listener);
      this.#removed();
      throw error;
    }
    let attached = true;
    return () => {
      if (attached) {
        attached = false;
        this.#commits = withoutOne(this.#commits, listener);
        this.#removed();
      }
    };
  }

  /**
   * Plain listeners first, then commit listeners, then the publish measure. Each listener is isolated: one that
   * throws does not keep the rest from hearing the commit, and the first error is rethrown once all have run.
   */
  emit(kind: CommitKind, version: number): void {
    const { measures } = this;
    const startMs = measures?.now() ?? 0;
    let failure: { readonly error: unknown } | null = null;
    const plain = this.#plain;
    for (const listener of plain) {
      try {
        listener();
      } catch (error) {
        failure ??= { error };
      }
    }
    const commits = this.#commits;
    if (commits.length > 0) {
      const commit: Commit = { kind, version };
      for (const listener of commits) {
        try {
          listener(commit);
        } catch (error) {
          failure ??= { error };
        }
      }
    }
    measures?.record({
      detail: {
        commit: kind,
        kind: "publish",
        listeners: plain.length + commits.length,
        store: this.name,
        version,
      },
      durationMs: measures.now() - startMs,
      startMs,
    });
    if (failure !== null) {
      throw failure.error;
    }
  }

  #added(): void {
    if (this.listenerCount === 1) {
      this.#onHeld?.(true);
    }
  }

  #removed(): void {
    if (this.listenerCount === 0) {
      this.#onHeld?.(false);
    }
  }
}

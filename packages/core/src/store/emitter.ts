import type { Measures } from "@/devtools/measures";
import { ListenerList } from "@/store/listener-list";
import type { Commit, CommitKind, Unsubscribe } from "@/store/types";

/** The listeners of one store: plain listeners, then commit listeners, then the publish measure. */
export class Emitter {
  readonly name: string;
  measures: Measures | null = null;
  readonly #plain = new ListenerList<undefined>();
  readonly #commits = new ListenerList<Commit>();
  readonly #onHeld: ((held: boolean) => void) | null;

  /** `onHeld` hears the listener count leave and return to zero (derived stores switch push mode with it). */
  constructor(name: string, onHeld: ((held: boolean) => void) | null = null) {
    this.name = name;
    this.#onHeld = onHeld;
  }

  get listenerCount(): number {
    return this.#plain.size + this.#commits.size;
  }

  listen(listener: () => void): Unsubscribe {
    return this.#attach(this.#plain, listener);
  }

  listenCommits(listener: (commit: Commit) => void): Unsubscribe {
    return this.#attach(this.#commits, listener);
  }

  /**
   * Each listener is isolated: one that throws does not keep the rest from hearing the commit, and the first error
   * is rethrown once all of them have run.
   */
  emit(kind: CommitKind, version: number): void {
    const measures = this.measures?.active === false ? null : this.measures;
    const startMs = measures?.now() ?? 0;
    const listeners = measures === null ? 0 : this.listenerCount;
    const plainFailure = this.#plain.notify(undefined);
    const commitFailure =
      this.#commits.size > 0 ? this.#commits.notify({ kind, version }) : null;
    measures?.record({
      detail: {
        commit: kind,
        kind: "publish",
        listeners,
        store: this.name,
        version,
      },
      durationMs: measures.now() - startMs,
      startMs,
    });
    const failure = plainFailure ?? commitFailure;
    if (failure !== null) {
      throw failure.error;
    }
  }

  #attach<A>(
    list: ListenerList<A>,
    listener: (argument: A) => void
  ): Unsubscribe {
    const entry = list.add(listener);
    if (this.listenerCount === 1) {
      try {
        this.#onHeld?.(true);
      } catch (error) {
        // The caller gets no unsubscribe, so the listener must not stay attached.
        list.remove(entry);
        this.#onHeld?.(false);
        throw error;
      }
    }
    return () => {
      if (list.remove(entry) && this.listenerCount === 0) {
        this.#onHeld?.(false);
      }
    };
  }
}

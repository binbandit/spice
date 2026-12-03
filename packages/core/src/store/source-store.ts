import { attachMeasures } from "@/devtools/measures";
import type { Measures } from "@/devtools/measures";
import { notifyBoundary } from "@/store/boundaries";
import { Emitter } from "@/store/emitter";
import { recordWrite } from "@/store/epoch";
import { deferToBatch, inFlush } from "@/store/flush";
import type { Observation } from "@/store/observation";
import type { Commit, Store, Unsubscribe, WriteOptions } from "@/store/types";

const detachNothing = () => {
  // observeWork attaches no listener
};

/**
 * A writable store. Every method is an own arrow property, so stores can be destructured, spread into views and
 * passed around unbound.
 */
export class SourceStore<T> implements Store<T> {
  readonly name: string;
  readonly #emitter: Emitter;
  readonly #observation: Observation | null;
  #value: T;
  #version = 0;
  #transitionPending = false;
  #transitionArmed = false;
  #batched = false;

  constructor(initial: T, name: string, observation: Observation | null) {
    this.name = name;
    this.#value = initial;
    this.#emitter = new Emitter(name);
    this.#observation = observation;
  }

  readonly get = (): T => this.#value;

  readonly version = (): number => this.#version;

  readonly subscribe = (listener: () => void): Unsubscribe =>
    this.#observe(this.#emitter.listen(listener));

  readonly subscribeCommits = (
    listener: (commit: Commit) => void
  ): Unsubscribe => this.#observe(this.#emitter.listenCommits(listener));

  readonly holdCommits = (listener: (commit: Commit) => void): Unsubscribe =>
    this.#emitter.listenCommits(listener);

  readonly observeWork = (): Unsubscribe => this.#observe(detachNothing);

  readonly set = (next: T, options?: WriteOptions): void => {
    if (Object.is(next, this.#value)) {
      return;
    }
    this.#value = next;
    this.#version += 1;
    recordWrite();
    if (options?.commit === "transition") {
      this.#transitionPending = true;
      if (!this.#transitionArmed) {
        this.#transitionArmed = true;
        notifyBoundary.arm(this.#publishTransition);
      }
      return;
    }
    // A default write absorbs a pending transition publish: one publish, as a default commit.
    this.#transitionPending = false;
    if (this.#batched) {
      return;
    }
    if (deferToBatch(this.#publishBatched)) {
      this.#batched = true;
      return;
    }
    inFlush("default", this.#emitDefault);
  };

  readonly update = (
    change: (previous: T) => T,
    options?: WriteOptions
  ): void => {
    this.set(change(this.#value), options);
  };

  readonly [attachMeasures] = (measures: Measures): void => {
    this.#emitter.measures = measures;
  };

  /** Listener count, for devtools. */
  subscribers(): number {
    return this.#emitter.listenerCount;
  }

  /** Ends observation for good; for the disposable variant. */
  protected closeObservation(): void {
    this.#observation?.close();
  }

  #observe(detach: Unsubscribe): Unsubscribe {
    return this.#observation === null
      ? detach
      : this.#observation.observe(detach);
  }

  readonly #emitDefault = (): void => {
    this.#emitter.emit("default", this.#version);
  };

  readonly #emitTransition = (): void => {
    this.#emitter.emit("transition", this.#version);
  };

  readonly #publishTransition = (): void => {
    this.#transitionArmed = false;
    if (this.#transitionPending) {
      this.#transitionPending = false;
      inFlush("transition", this.#emitTransition);
    }
  };

  // Runs inside the batch's flush; publishing as a default commit makes that flush default.
  readonly #publishBatched = (): void => {
    this.#batched = false;
    this.#transitionPending = false;
    inFlush("default", this.#emitDefault);
  };
}

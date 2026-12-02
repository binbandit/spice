import { registerDevtools } from "@/devtools/hook";
import type { DerivedInspection } from "@/devtools/hook";
import { attachMeasures } from "@/devtools/measures";
import type { Measures } from "@/devtools/measures";
import { DerivedCycleError } from "@/store/derived-cycle-error";
import { DerivedWriteError } from "@/store/derived-write-error";
import { Emitter } from "@/store/emitter";
import { writeEpoch } from "@/store/epoch";
import { deferToFlushEnd, flushCommitKind, inFlush } from "@/store/flush";
import { isHoldableStore } from "@/store/guards";
import { Observation } from "@/store/observation";
import { SourceStore } from "@/store/source-store";
import type {
  Commit,
  CommitKind,
  HoldableStore,
  ReadableStore,
  Unsubscribe,
} from "@/store/types";

/** The tracking `get` a derived `read` receives: reading a store through it makes the store a dependency. */
export type Track = <U>(source: ReadableStore<U>) => U;

export interface DerivedSpec<T> {
  readonly name: string;
  /** Must be pure: it may run on any `get` and on any dependency commit. */
  readonly read: (get: Track) => T;
  /** Decides whether a recompute is a change (default `Object.is`); an equal result keeps the old value. */
  readonly equals?: (previous: T, next: T) => boolean;
}

export interface DerivedStore<T> extends HoldableStore<T> {
  /** Names of the stores the last computation read, in read order. */
  readonly dependencies: () => readonly string[];
  readonly dispose: () => void;
}

const listenToNothing = () => {
  // demand without a listener, for dependencies that cannot observeWork
};

const observe = (store: ReadableStore<unknown>): Unsubscribe =>
  isHoldableStore(store)
    ? store.observeWork()
    : store.subscribe(listenToNothing);

type Dependencies = Map<ReadableStore<unknown>, number>;

// Names of the derived stores refreshing right now, outermost first; meeting one of them again is a cycle.
const refreshing: string[] = [];

/** Releases entries `next` no longer has and attaches the ones it gained. */
const rewire = (
  attached: Map<ReadableStore<unknown>, Unsubscribe>,
  next: Dependencies,
  attach: (store: ReadableStore<unknown>) => Unsubscribe
): void => {
  for (const [store, release] of attached) {
    if (!next.has(store)) {
      attached.delete(store);
      release();
    }
  }
  for (const store of next.keys()) {
    if (!attached.has(store)) {
      attached.set(store, attach(store));
    }
  }
};

/**
 * Pull mode (no listeners): `get` validates the recorded dependency versions and recomputes only when one moved.
 * Push mode (any listener): it holds commits on every dependency; a commit recomputes it inside the flush and
 * defers its publish to the end, so a diamond publishes once and keeps the commit kind of its causes.
 */
class Derived<T> implements DerivedStore<T> {
  readonly name: string;
  readonly #read: (get: Track) => T;
  readonly #equals: (previous: T, next: T) => boolean;
  readonly #emitter: Emitter;
  readonly #observation: Observation;
  #computed: { readonly value: T } | null = null;
  #version = 0;
  #dependencies: Dependencies = new Map();
  #tracking: Dependencies | null = null;
  #holds: Map<ReadableStore<unknown>, Unsubscribe> | null = null;
  #observed: Map<ReadableStore<unknown>, Unsubscribe> | null = null;
  #dirty = false;
  // This store's position in `refreshing` while it refreshes, else -1.
  #refreshing = -1;
  // The write epoch this value was last validated at, and whether every upstream store advances that epoch (a
  // foreign store's writes do not, so a graph that reaches one must always re-validate).
  #validatedAt = -1;
  #closed = false;
  #queued = false;
  #disposed = false;
  #recomputes = 0;
  #lastCommit: CommitKind | null = null;
  #recomputeListeners: readonly (() => void)[] = [];
  readonly #releaseDevtools: Unsubscribe | null;

  constructor(spec: DerivedSpec<T>) {
    this.name = spec.name;
    this.#read = spec.read;
    this.#equals = spec.equals ?? Object.is;
    this.#emitter = new Emitter(spec.name, (held) => this.#setPushMode(held));
    this.#observation = new Observation(() => this.#observeDependencies());
    this.#releaseDevtools = registerDevtools(() => ({
      dependencies: this.dependencies,
      inspect: () => this.inspect(),
      kind: "derived-store",
      name: this.name,
      store: this,
      watchRecomputes: (listener) => this.watchRecomputes(listener),
    }));
  }

  readonly get = (): T => this.#refresh().value;

  readonly version = (): number => {
    this.#refresh();
    return this.#version;
  };

  readonly subscribe = (listener: () => void): Unsubscribe =>
    this.#observation.observe(this.#emitter.listen(listener));

  readonly subscribeCommits = (
    listener: (commit: Commit) => void
  ): Unsubscribe =>
    this.#observation.observe(this.#emitter.listenCommits(listener));

  readonly holdCommits = (listener: (commit: Commit) => void): Unsubscribe =>
    this.#emitter.listenCommits(listener);

  readonly observeWork = (): Unsubscribe =>
    this.#observation.observe(listenToNothing);

  readonly dependencies = (): readonly string[] =>
    Array.from(this.#dependencies.keys(), (store) => store.name);

  readonly dispose = (): void => {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#observation.close();
    this.#setPushMode(false);
    this.#releaseDevtools?.();
  };

  readonly [attachMeasures] = (measures: Measures): void => {
    this.#emitter.measures = measures;
  };

  inspect(): DerivedInspection {
    const computed = this.#computed;
    return {
      lastCommit: this.#lastCommit,
      recomputes: this.#recomputes,
      state:
        computed === null || this.#dependenciesMoved() ? "stale" : "computed",
      subscribers: this.#emitter.listenerCount,
      value: computed?.value,
      version: this.#version,
    };
  }

  watchRecomputes(listener: () => void): Unsubscribe {
    this.#recomputeListeners = [...this.#recomputeListeners, listener];
    return () => {
      this.#recomputeListeners = this.#recomputeListeners.filter(
        (watching) => watching !== listener
      );
    };
  }

  readonly #track: Track = (source) => {
    const value = source.get();
    const tracking = this.#tracking;
    if (tracking !== null && !tracking.has(source)) {
      tracking.set(source, source.version());
    }
    return value;
  };

  #dependenciesMoved(): boolean {
    for (const [store, version] of this.#dependencies) {
      if (store.version() !== version) {
        return true;
      }
    }
    return false;
  }

  #refresh(): { readonly value: T } {
    const computed = this.#computed;
    if (
      computed !== null &&
      this.#closed &&
      this.#validatedAt === writeEpoch()
    ) {
      return computed;
    }
    if (this.#refreshing !== -1) {
      throw new DerivedCycleError([
        ...refreshing.slice(this.#refreshing),
        this.name,
      ]);
    }
    this.#refreshing = refreshing.length;
    refreshing.push(this.name);
    try {
      const fresh =
        computed !== null && !this.#dependenciesMoved()
          ? computed
          : this.#recompute(computed);
      this.#closed = this.#upstreamClosed();
      this.#validatedAt = writeEpoch();
      return fresh;
    } finally {
      refreshing.pop();
      this.#refreshing = -1;
    }
  }

  #upstreamClosed(): boolean {
    for (const store of this.#dependencies.keys()) {
      const closed =
        store instanceof SourceStore ||
        (store instanceof Derived && store.#closed);
      if (!closed) {
        return false;
      }
    }
    return true;
  }

  #recompute(previous: { readonly value: T } | null): { readonly value: T } {
    const tracking: Dependencies = new Map();
    this.#tracking = tracking;
    let next: T;
    try {
      next = this.#read(this.#track);
    } finally {
      this.#tracking = null;
    }
    for (const [store, version] of tracking) {
      if (store.version() !== version) {
        throw new DerivedWriteError(this.name, store.name);
      }
    }
    this.#recomputes += 1;
    this.#dependencies = tracking;
    if (this.#holds !== null) {
      rewire(this.#holds, tracking, this.#hold);
    }
    if (this.#observed !== null) {
      rewire(this.#observed, tracking, observe);
    }
    let computed = previous;
    // The first value is version 0; later values bump the version only when they differ.
    if (computed === null) {
      computed = { value: next };
    } else if (!this.#equals(computed.value, next)) {
      computed = { value: next };
      this.#version += 1;
      this.#dirty = this.#holds !== null;
    }
    this.#computed = computed;
    for (const listener of this.#recomputeListeners) {
      listener();
    }
    return computed;
  }

  readonly #hold = (store: ReadableStore<unknown>): Unsubscribe => {
    const poke = (commit: Commit) => {
      if (this.#tracking !== null) {
        throw new DerivedWriteError(this.name, store.name);
      }
      inFlush(commit.kind, this.#onPoke);
    };
    return isHoldableStore(store)
      ? store.holdCommits(poke)
      : store.subscribeCommits(poke);
  };

  readonly #onPoke = (): void => {
    this.#refresh();
    if (this.#dirty && !this.#queued) {
      this.#queued = true;
      deferToFlushEnd(this.#publish);
    }
  };

  readonly #publish = (): void => {
    this.#queued = false;
    if (!this.#dirty) {
      return;
    }
    this.#dirty = false;
    const kind = flushCommitKind();
    this.#lastCommit = kind;
    this.#emitter.emit(kind, this.#version);
  };

  #setPushMode(held: boolean): void {
    if (held && !this.#disposed) {
      // Compute before holding: a value that moved while nobody listened is not a change to publish, and a read
      // that throws leaves the store out of push mode.
      this.#refresh();
      const holds = new Map<ReadableStore<unknown>, Unsubscribe>();
      this.#holds = holds;
      rewire(holds, this.#dependencies, this.#hold);
      return;
    }
    const holds = this.#holds;
    this.#holds = null;
    this.#dirty = false;
    for (const release of holds?.values() ?? []) {
      release();
    }
  }

  #observeDependencies(): Unsubscribe {
    const observed = new Map<ReadableStore<unknown>, Unsubscribe>();
    this.#observed = observed;
    this.#refresh();
    rewire(observed, this.#dependencies, observe);
    return () => {
      this.#observed = null;
      for (const release of observed.values()) {
        release();
      }
    };
  }
}

/** A store computed from other stores, with dependencies tracked per computation. */
export const createDerivedStore = <T>(spec: DerivedSpec<T>): DerivedStore<T> =>
  new Derived(spec);

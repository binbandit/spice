import { registerDevtools } from "@/devtools/hook";
import { attachMeasures } from "@/devtools/measures";
import type { Measures } from "@/devtools/measures";
import { realClock } from "@/scheduling/clock";
import type { Clock } from "@/scheduling/clock";
import { ClassifiedFailure } from "@/store/classified-failure";
import type { Failure } from "@/store/classified-failure";
import { Observation } from "@/store/observation";
import { PromiseCache } from "@/store/promise-cache";
import { SourceStore } from "@/store/source-store";
import type { SuspenseThenable } from "@/store/thenable";
import type {
  CommitKind,
  HoldableStore,
  StoreOptions,
  Unsubscribe,
  WriteOptions,
} from "@/store/types";

export type ResourceSnapshot<T> =
  | { readonly status: "loading"; readonly previous?: T }
  | { readonly status: "ready"; readonly value: T }
  | {
      readonly status: "failed";
      readonly failure: Failure;
      readonly previous?: T;
    }
  | { readonly status: "empty" }
  | { readonly status: "unavailable"; readonly reason: string };

export type Settled<T> = Exclude<
  ResourceSnapshot<T>,
  { readonly status: "loading" }
>;

export interface ResourceSpec<T> extends StoreOptions {
  /** `null` or `undefined` installs `empty`. */
  readonly read: (signal: AbortSignal) => Promise<T | null | undefined>;
  /** How long an installed value counts as fresh for `load()`; unset means forever. */
  readonly freshMs?: number;
  /** Revalidate without a `loading` snapshot, keeping the snapshot object when the value is the same. */
  readonly quietRevalidation?: {
    readonly isSameValue: (previous: T, next: T) => boolean;
  };
  /** Failure codes that mean "not available here" rather than "failed". */
  readonly unavailableCodes?: readonly string[];
  /** What a failure keeps of the installed value (default: all of it). */
  readonly failurePolicy?: {
    readonly retain: (previous: T) => T | null | undefined;
  };
  readonly readObserver?: {
    readonly noteSuccess: () => void;
    readonly noteFailure: (failure: Failure) => void;
  };
  readonly clock?: Clock;
  /** Commit kinds for settled snapshots and for `ingest`; both default to `transition`. */
  readonly commit?: {
    readonly settle?: CommitKind;
    readonly ingest?: CommitKind;
  };
  readonly onDispose?: () => void;
}

export type WriteRun<T> = () =>
  | T
  | null
  | undefined
  | Promise<T | null | undefined>;

export interface ResourceStore<T> {
  readonly snapshots: HoldableStore<ResourceSnapshot<T>>;
  /** The snapshot to show, for Suspense: pending only while there is nothing settled to show. */
  readonly promise: () => SuspenseThenable<Settled<T>>;
  readonly onSettle: (listener: (snapshot: Settled<T>) => void) => Unsubscribe;
  /** Reads once; later calls revalidate quietly only when `freshMs` has passed. */
  readonly load: () => Promise<void>;
  /** Supersedes any read and reads loudly (`loading` with `previous`). */
  readonly refresh: () => Promise<void>;
  /** Re-reads (joining an in-flight read) once something was installed, or after `failed`/`empty`. */
  readonly heal: () => void;
  /** Supersedes any read and makes the installed value stale. */
  readonly expire: () => void;
  /** Runs a mutation and installs its result; a failure re-reads and rethrows. */
  readonly write: (run: WriteRun<T>) => Promise<T | null | undefined>;
  /** Like `write`, but a `ClassifiedFailure` installs `failed` instead of throwing. */
  readonly settleWrite: (run: WriteRun<T>) => Promise<void>;
  /** Installs a pushed value, superseding any read. */
  readonly ingest: (value: T | null | undefined) => void;
  /** Back to `loading` with nothing installed. */
  readonly reset: () => void;
  readonly dispose: () => void;
}

/** The value a snapshot carries: ready values, and the previous value while loading or failed. */
export const valueOf = <T>(snapshot: ResourceSnapshot<T>): T | null => {
  switch (snapshot.status) {
    case "ready": {
      return snapshot.value;
    }
    case "loading":
    case "failed": {
      return snapshot.previous ?? null;
    }
    default: {
      return null;
    }
  }
};

const loading = Object.freeze({ status: "loading" } as const);
const empty = Object.freeze({ status: "empty" } as const);
const notInstalled: unique symbol = Symbol("dune.resource.notInstalled");
const keepAll = <T>(previous: T): T => previous;
const commitOptions = (
  kind: CommitKind | undefined
): WriteOptions | undefined =>
  (kind ?? "transition") === "transition"
    ? { commit: "transition" }
    : undefined;

// A synchronous throw from `read` becomes a rejection, so a read always settles after `#read` recorded it.
const startRead = <T>(
  read: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal
): Promise<T> => {
  try {
    return Promise.resolve(read(signal));
  } catch (error) {
    return Promise.reject(error);
  }
};

/**
 * Single-flight reads keyed by a generation: superseding bumps the generation and aborts the in-flight read, and
 * a result whose generation is gone is dropped.
 */
class Resource<T> implements ResourceStore<T> {
  readonly snapshots: SourceStore<ResourceSnapshot<T>>;
  readonly #spec: ResourceSpec<T>;
  readonly #observation: Observation | null;
  readonly #cache = new PromiseCache<Settled<T>>();
  readonly #clock: Clock;
  readonly #settleCommit: WriteOptions | undefined;
  readonly #ingestCommit: WriteOptions | undefined;
  #installed: T | typeof notInstalled = notInstalled;
  #installedAt = 0;
  #generation = 0;
  #inFlight: {
    readonly controller: AbortController;
    readonly done: Promise<void>;
  } | null = null;
  #disposed = false;
  #settleListeners: readonly ((snapshot: Settled<T>) => void)[] = [];
  #releaseDevtools: Unsubscribe | null = null;

  constructor(spec: ResourceSpec<T>) {
    this.#spec = spec;
    this.#observation =
      spec.onObserved === undefined ? null : new Observation(spec.onObserved);
    this.snapshots = new SourceStore<ResourceSnapshot<T>>(
      loading,
      spec.name ?? "unnamed",
      this.#observation
    );
    this.#clock = spec.clock ?? realClock;
    this.#settleCommit = commitOptions(spec.commit?.settle);
    this.#ingestCommit = commitOptions(spec.commit?.ingest);
    if (spec.name !== undefined) {
      const { snapshots } = this;
      this.#releaseDevtools = registerDevtools(() => ({
        family: "resource",
        kind: "store",
        name: snapshots.name,
        store: snapshots,
        subscribers: () => snapshots.subscribers(),
      }));
    }
  }

  readonly promise = (): SuspenseThenable<Settled<T>> =>
    this.#cache.current(this.#startWait);

  readonly onSettle = (
    listener: (snapshot: Settled<T>) => void
  ): Unsubscribe => {
    this.#settleListeners = [...this.#settleListeners, listener];
    return () => {
      this.#settleListeners = this.#settleListeners.filter(
        (settle) => settle !== listener
      );
    };
  };

  readonly load = (): Promise<void> => {
    if (this.#installed === notInstalled) {
      return this.#read("loud");
    }
    const { freshMs } = this.#spec;
    if (
      freshMs === undefined ||
      (this.snapshots.get().status === "ready" &&
        this.#clock.monotonicNow() - this.#installedAt < freshMs)
    ) {
      return Promise.resolve();
    }
    return this.#read("quiet");
  };

  readonly refresh = (): Promise<void> => {
    this.#supersede();
    return this.#read("loud");
  };

  readonly heal = (): void => {
    const { status } = this.snapshots.get();
    if (
      this.#installed !== notInstalled ||
      status === "failed" ||
      status === "empty"
    ) {
      void this.#read("loud");
    }
  };

  readonly expire = (): void => {
    this.#supersede();
    if (this.#installed !== notInstalled) {
      this.#installedAt = Number.NEGATIVE_INFINITY;
    }
    this.#cache.forget();
  };

  readonly write = async (run: WriteRun<T>): Promise<T | null | undefined> => {
    this.#supersede();
    const generation = this.#generation;
    let value: T | null | undefined;
    try {
      value = await run();
    } catch (error) {
      if (this.#isCurrent(generation)) {
        this.#supersede();
        void this.#read("loud");
      }
      throw error;
    }
    if (this.#isCurrent(generation)) {
      this.#supersede();
      this.#install(value, this.#settleCommit);
    }
    return value;
  };

  readonly settleWrite = async (run: WriteRun<T>): Promise<void> => {
    this.#supersede();
    const generation = this.#generation;
    let value: T | null | undefined;
    try {
      value = await run();
    } catch (error) {
      if (
        !(error instanceof ClassifiedFailure && this.#isCurrent(generation))
      ) {
        throw error;
      }
      this.#supersede();
      this.#installFailure(error.failure);
      return;
    }
    if (this.#isCurrent(generation)) {
      this.#supersede();
      this.#install(value, this.#settleCommit);
    }
  };

  readonly ingest = (value: T | null | undefined): void => {
    if (this.#disposed) {
      return;
    }
    this.#supersede();
    this.#install(value, this.#ingestCommit);
  };

  readonly reset = (): void => {
    if (this.#disposed) {
      return;
    }
    this.#supersede();
    this.#installed = notInstalled;
    this.#cache.forget();
    this.snapshots.set(loading);
  };

  readonly dispose = (): void => {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#settleListeners = [];
    this.#supersede();
    try {
      this.#observation?.close();
      this.#releaseDevtools?.();
    } finally {
      this.#spec.onDispose?.();
    }
  };

  readonly [attachMeasures] = (measures: Measures): void => {
    this.snapshots[attachMeasures](measures);
  };

  readonly #startWait = (): void => {
    void this.#settleAfterLoad();
  };

  // A wait whose load turns out to be a no-op (a fresh value after `expire`) settles on what is already there.
  async #settleAfterLoad(): Promise<void> {
    await this.load();
    const snapshot = this.snapshots.get();
    if (snapshot.status !== "loading") {
      this.#cache.settle(snapshot);
    }
  }

  #isCurrent(generation: number): boolean {
    return !this.#disposed && generation === this.#generation;
  }

  #supersede(): void {
    this.#generation += 1;
    const inFlight = this.#inFlight;
    this.#inFlight = null;
    inFlight?.controller.abort();
  }

  #read(mode: "loud" | "quiet"): Promise<void> {
    if (this.#disposed) {
      return Promise.resolve();
    }
    const joined = this.#joinable();
    if (joined !== null) {
      return joined;
    }
    const generation = this.#generation;
    this.#beforeRead(mode);
    // A listener of the loading publish may have started or superseded a read meanwhile.
    const raced = this.#joinable();
    if (generation !== this.#generation || raced !== null) {
      return raced ?? Promise.resolve();
    }
    const controller = new AbortController();
    const done = this.#runRead(controller, generation);
    this.#inFlight = { controller, done };
    return done;
  }

  #joinable(): Promise<void> | null {
    return this.#inFlight?.done ?? null;
  }

  async #runRead(
    controller: AbortController,
    generation: number
  ): Promise<void> {
    let value: T | null | undefined;
    try {
      value = await startRead(this.#spec.read, controller.signal);
    } catch (error) {
      if (!this.#finish(controller, generation)) {
        return;
      }
      if (!(error instanceof ClassifiedFailure)) {
        throw error;
      }
      this.#installFailure(error.failure);
      return;
    }
    if (this.#finish(controller, generation)) {
      this.#spec.readObserver?.noteSuccess();
      this.#install(value, this.#settleCommit);
    }
  }

  /** Frees the in-flight slot if this read still holds it; true when its result still counts. */
  #finish(controller: AbortController, generation: number): boolean {
    if (this.#inFlight?.controller === controller) {
      this.#inFlight = null;
    }
    return this.#isCurrent(generation);
  }

  #beforeRead(mode: "loud" | "quiet"): void {
    const installed = this.#installed;
    if (installed === notInstalled) {
      // Re-reading an empty resource keeps showing `empty`; anything else has nothing to show while loading.
      if (this.snapshots.get().status !== "empty") {
        this.#cache.forget();
        this.snapshots.set(loading);
      }
      return;
    }
    if (mode === "loud" && this.#spec.quietRevalidation === undefined) {
      this.snapshots.set({ previous: installed, status: "loading" });
    }
  }

  #install(
    value: T | null | undefined,
    commit: WriteOptions | undefined
  ): void {
    if (value === null || value === undefined) {
      this.#installed = notInstalled;
      this.#settle(empty, commit);
      return;
    }
    const now = this.#clock.monotonicNow();
    const installed = this.#installed;
    if (
      installed !== notInstalled &&
      this.#spec.quietRevalidation?.isSameValue(installed, value) === true
    ) {
      this.#installedAt = now;
      const current = this.snapshots.get();
      this.#settle(
        current.status === "ready"
          ? current
          : { status: "ready", value: installed },
        commit
      );
      return;
    }
    this.#installed = value;
    this.#installedAt = now;
    this.#settle({ status: "ready", value }, commit);
  }

  #installFailure(failure: Failure): void {
    const commit = this.#settleCommit;
    if (this.#spec.unavailableCodes?.includes(failure.code) === true) {
      this.#settle({ reason: failure.code, status: "unavailable" }, commit);
      return;
    }
    this.#spec.readObserver?.noteFailure(failure);
    const installed = this.#installed;
    if (installed !== notInstalled) {
      const retained = (this.#spec.failurePolicy?.retain ?? keepAll)(installed);
      this.#installed = retained ?? notInstalled;
    }
    const previous = this.#installed;
    this.#settle(
      previous === notInstalled
        ? { failure, status: "failed" }
        : { failure, previous, status: "failed" },
      commit
    );
  }

  #settle(snapshot: Settled<T>, commit: WriteOptions | undefined): void {
    this.snapshots.set(snapshot, commit);
    this.#cache.settle(snapshot);
    for (const listener of this.#settleListeners) {
      listener(snapshot);
    }
  }
}

/** An async-loaded value with single-flight reads, supersession and classified failures. */
export const createResourceStore = <T>(
  spec: ResourceSpec<T>
): ResourceStore<T> => new Resource(spec);

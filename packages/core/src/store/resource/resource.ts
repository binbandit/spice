import { realClock } from "@usespice/scheduling";
import type { Clock } from "@usespice/scheduling";

import { registerDevtools } from "@/devtools/hook";
import { attachMeasures } from "@/devtools/measures";
import type { Measures } from "@/devtools/measures";
import { ClassifiedFailure } from "@/store/classified-failure";
import type { Failure } from "@/store/classified-failure";
import { Observation } from "@/store/observation";
import { PromiseCache } from "@/store/promise-cache";
import {
  emptySnapshot,
  failedSnapshot,
  loadingSnapshot,
  nothing,
  readingSnapshot,
  readySnapshot,
} from "@/store/resource/content";
import type { Content } from "@/store/resource/content";
import { advance } from "@/store/resource/phase";
import type { Phase, Step } from "@/store/resource/phase";
import type {
  ResourceSnapshot,
  ResourceSpec,
  ResourceStore,
  Settled,
  WriteRun,
} from "@/store/resource/types";
import { SourceStore } from "@/store/source-store";
import type { SuspenseThenable } from "@/store/thenable";
import type { CommitKind, Unsubscribe, WriteOptions } from "@/store/types";

const asCommit = (kind: CommitKind | undefined): WriteOptions | undefined =>
  (kind ?? "transition") === "transition"
    ? { commit: "transition" }
    : undefined;

// A synchronous throw from `read` becomes a rejection, so every read settles through the same path.
const callRead = <T>(
  read: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal
): Promise<T> => {
  try {
    return Promise.resolve(read(signal));
  } catch (error) {
    return Promise.reject(error);
  }
};

/** Settles `outcome` the way `work` settles. */
const settleWith = async (
  work: Promise<undefined>,
  outcome: {
    readonly resolve: (value: undefined) => void;
    readonly reject: (reason: unknown) => void;
  }
): Promise<void> => {
  try {
    outcome.resolve(await work);
  } catch (error) {
    outcome.reject(error);
  }
};

/**
 * A resource is two small state machines: `#phase` (idle, reading, writing, disposed; changed only through
 * `advance`) decides which results still count, and `#content` (what is installed) decides what each snapshot shows.
 */
class Resource<T> implements ResourceStore<T> {
  readonly snapshots: SourceStore<ResourceSnapshot<T>>;
  readonly #spec: ResourceSpec<T>;
  readonly #observation: Observation | null;
  readonly #cache = new PromiseCache<Settled<T>>();
  readonly #clock: Clock;
  readonly #settleCommit: WriteOptions | undefined;
  readonly #ingestCommit: WriteOptions | undefined;
  #phase: Phase = { kind: "idle", ticket: 0 };
  #content: Content<T> = nothing;
  #settleListeners: readonly ((snapshot: Settled<T>) => void)[] = [];
  #releaseDevtools: Unsubscribe | null = null;

  constructor(spec: ResourceSpec<T>) {
    this.#spec = spec;
    this.#observation =
      spec.onObserved === undefined ? null : new Observation(spec.onObserved);
    this.snapshots = new SourceStore<ResourceSnapshot<T>>(
      loadingSnapshot,
      spec.name ?? "unnamed",
      this.#observation
    );
    this.#clock = spec.clock ?? realClock;
    this.#settleCommit = asCommit(spec.commit?.settle);
    this.#ingestCommit = asCommit(spec.commit?.ingest);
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
    this.#cache.current(this.#beginWait);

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

  readonly load = (): Promise<undefined> => {
    const content = this.#content;
    if (content.kind === "none") {
      return this.#read("loud");
    }
    const { freshMs } = this.#spec;
    const stale =
      freshMs !== undefined &&
      this.#clock.monotonicNow() - content.at >= freshMs;
    // A value stays put unless it went stale, or a failure is showing while a fresh value is due.
    if (
      freshMs === undefined ||
      (!stale && this.snapshots.get().status === "ready")
    ) {
      return Promise.resolve(undefined);
    }
    return this.#read("quiet");
  };

  readonly refresh: ResourceStore<T>["refresh"] = (options) => {
    this.#step({ kind: "supersede" });
    return this.#read(options?.quiet === true ? "quiet" : "loud");
  };

  readonly invalidate = (): void => {
    const phase = this.#phase;
    if (phase.kind === "reading") {
      phase.invalidated = true;
    } else if (phase.kind !== "disposed") {
      this.heal();
    }
  };

  readonly heal = (): void => {
    const { status } = this.snapshots.get();
    if (
      this.#content.kind === "value" ||
      status === "failed" ||
      status === "empty"
    ) {
      void this.#read("loud");
    }
  };

  readonly expire = (): void => {
    this.#step({ kind: "supersede" });
    const content = this.#content;
    if (content.kind === "value") {
      this.#content = { ...content, at: Number.NEGATIVE_INFINITY };
    }
    this.#cache.forget();
  };

  readonly write = async (run: WriteRun<T>): Promise<T | null | undefined> => {
    const writing = this.#step({ kind: "write" });
    let value: T | null | undefined;
    try {
      value = await run();
    } catch (error) {
      // The server's state is unknown after a failed write: read it again.
      if (this.#landed(writing)) {
        void this.#read("loud");
      }
      throw error;
    }
    if (this.#landed(writing)) {
      this.#install(value, this.#settleCommit);
    }
    return value;
  };

  readonly settleWrite = async (run: WriteRun<T>): Promise<undefined> => {
    const writing = this.#step({ kind: "write" });
    let value: T | null | undefined;
    try {
      value = await run();
    } catch (error) {
      if (!(error instanceof ClassifiedFailure && this.#landed(writing))) {
        throw error;
      }
      this.#fail(error.failure);
      return;
    }
    if (this.#landed(writing)) {
      this.#install(value, this.#settleCommit);
    }
  };

  readonly ingest = (value: T | null | undefined): void => {
    if (this.#phase.kind !== "disposed") {
      this.#step({ kind: "supersede" });
      this.#install(value, this.#ingestCommit);
    }
  };

  readonly reset = (): void => {
    if (this.#phase.kind !== "disposed") {
      this.#step({ kind: "supersede" });
      this.#content = nothing;
      this.#cache.forget();
      this.snapshots.set(loadingSnapshot);
    }
  };

  readonly dispose = (): void => {
    if (this.#phase.kind === "disposed") {
      return;
    }
    this.#step({ kind: "dispose" });
    this.#settleListeners = [];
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

  // A Suspense wait whose load turns out to be a no-op (a fresh value after `expire`) settles on what is shown.
  readonly #beginWait = (): void => {
    void this.#settleWhenLoaded();
  };

  async #settleWhenLoaded(): Promise<void> {
    await this.load();
    const snapshot = this.snapshots.get();
    if (snapshot.status !== "loading") {
      this.#cache.settle(snapshot);
    }
  }

  /** Applies a step; leaving a running read for a newer ticket aborts it. Returns the new phase. */
  #step(step: Step): Phase {
    const before = this.#phase;
    const after = advance(before, step);
    this.#phase = after;
    if (before.kind === "reading" && after.ticket !== before.ticket) {
      before.controller.abort();
    }
    return after;
  }

  /** A write landed with nothing newer started: it supersedes any read that began meanwhile, then installs. */
  #landed(writing: Phase): boolean {
    if (
      this.#phase.ticket !== writing.ticket ||
      this.#phase.kind === "disposed"
    ) {
      return false;
    }
    this.#step({ kind: "supersede" });
    return true;
  }

  /** The read in flight, shared, or a new one: registered first, then announced, then started. */
  #read(mode: "loud" | "quiet"): Promise<undefined> {
    const current = this.#phase;
    if (current.kind === "reading") {
      return current.done;
    }
    if (current.kind === "disposed") {
      return Promise.resolve(undefined);
    }
    const outcome = Promise.withResolvers<undefined>();
    const done = outcome.promise;
    const reading = this.#step({
      controller: new AbortController(),
      done,
      kind: "read",
    });
    // Announcing publishes `loading`; its listeners may join this read (fine) or supersede it before it starts.
    if (mode === "loud") {
      this.#show(
        readingSnapshot(
          this.#content,
          this.snapshots.get(),
          this.#spec.quietRevalidation === undefined
        )
      );
    }
    const now = this.#phase;
    if (now === reading && reading.kind === "reading") {
      void settleWith(this.#runRead(reading), outcome);
    } else if (now.kind === "reading") {
      void settleWith(now.done, outcome);
    } else {
      outcome.resolve(undefined);
    }
    return done;
  }

  async #runRead(
    reading: Phase & { readonly kind: "reading" }
  ): Promise<undefined> {
    let result: { value: T | null | undefined } | { error: unknown };
    try {
      result = {
        value: await callRead(this.#spec.read, reading.controller.signal),
      };
    } catch (error) {
      result = { error };
    }
    if (this.#phase !== reading) {
      return;
    }
    const idle = this.#step({ kind: "finish", phase: reading });
    if ("error" in result) {
      if (!(result.error instanceof ClassifiedFailure)) {
        throw result.error;
      }
      this.#fail(result.error.failure);
    } else {
      this.#spec.readObserver?.noteSuccess();
      this.#install(result.value, this.#settleCommit);
    }
    // Settle listeners can start new work, even a read that shares the same ticket.
    if (reading.invalidated && this.#phase === idle) {
      void this.#read("quiet");
    }
  }

  #show(snapshot: ResourceSnapshot<T> | null): void {
    if (snapshot === null) {
      return;
    }
    if (snapshot.status === "loading" && snapshot.previous === undefined) {
      // Nothing settled is left to show, so a Suspense reader waits for the next settle.
      this.#cache.forget();
    }
    this.snapshots.set(snapshot);
  }

  #install(next: T | null | undefined, commit: WriteOptions | undefined): void {
    if (next === null || next === undefined) {
      this.#content = nothing;
      this.#settle(emptySnapshot, commit);
      return;
    }
    const content = this.#content;
    const same =
      content.kind === "value" &&
      this.#spec.quietRevalidation?.isSameValue(content.value, next) === true;
    // An equal value under quiet revalidation keeps the installed one, so the shown snapshot keeps its identity.
    const value = same ? content.value : next;
    this.#content = { at: this.#clock.monotonicNow(), kind: "value", value };
    this.#settle(
      same
        ? readySnapshot(value, this.snapshots.get())
        : { status: "ready", value },
      commit
    );
  }

  #fail(failure: Failure): void {
    if (this.#spec.unavailableCodes?.includes(failure.code) === true) {
      this.#settle(
        { reason: failure.code, status: "unavailable" },
        this.#settleCommit
      );
      return;
    }
    this.#spec.readObserver?.noteFailure(failure);
    const content = this.#content;
    if (content.kind === "value") {
      const retained =
        this.#spec.failurePolicy === undefined
          ? content.value
          : this.#spec.failurePolicy.retain(content.value);
      this.#content =
        retained === null || retained === undefined
          ? nothing
          : { ...content, value: retained };
    }
    this.#settle(failedSnapshot(failure, this.#content), this.#settleCommit);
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

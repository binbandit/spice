import { attachMeasures, isMeasurable } from "@/devtools/measures";
import type { Measures } from "@/devtools/measures";
import { memberUnobservedBoundary } from "@/store/boundaries";
import type { MemberEntry, MemberHost } from "@/store/family/types";
import {
  disposerOf,
  isHoldableStore,
  isObject,
  isReadableStore,
  isWritableStore,
} from "@/store/guards";
import { Observation } from "@/store/observation";
import type {
  Commit,
  ObservedCleanup,
  ReadableStore,
  Unsubscribe,
  WriteOptions,
} from "@/store/types";

const hasSnapshots = (
  value: object
): value is { readonly snapshots: ReadableStore<unknown> } =>
  "snapshots" in value && isReadableStore(value.snapshots);

const releaseNothing = () => {
  // a member that is gone takes no new holds, and one `keep` was never asked about has no ask to end
};

type Phase = "live" | "collected" | "disposed";

/**
 * One member's lifecycle. Readers reach it through a view that counts every subscription: while any is live the
 * member is held and `keep` cannot collect it. Collecting freezes the view on its last value.
 */
export class Member<K, M> implements MemberEntry<K, M> {
  readonly key: K;
  readonly text: string;
  readonly sequence: number;
  readonly view: M;
  readonly #host: MemberHost<K, M>;
  readonly #created: M;
  readonly #store: ReadableStore<unknown> | null;
  readonly #observation: Observation | null;
  #phase: Phase = "live";
  #held = 0;
  #endKeep: () => void = releaseNothing;
  #frozen: { readonly value: unknown; readonly version: number } | null = null;

  constructor(
    host: MemberHost<K, M>,
    key: K,
    text: string,
    sequence: number,
    seed: unknown
  ) {
    this.#host = host;
    this.key = key;
    this.text = text;
    this.sequence = sequence;
    const created = host.spec.create({ key, seed, text });
    this.#created = created;
    const { onObserved } = host.spec;
    this.#observation =
      onObserved === undefined
        ? null
        : new Observation(
            () => onObserved({ key, member: this.view, text }),
            memberUnobservedBoundary
          );
    if (isReadableStore(created)) {
      this.#store = created;
      this.view = { ...created, ...this.#storeView(created, true) };
    } else if (isObject(created) && hasSnapshots(created)) {
      this.#store = created.snapshots;
      this.view = {
        ...created,
        snapshots: {
          ...created.snapshots,
          ...this.#storeView(created.snapshots, false),
        },
      };
    } else {
      this.#store = null;
      this.view = created;
    }
  }

  get name(): string {
    return this.#store?.name ?? `${this.#host.name}:${this.text}`;
  }

  /** A listener may already have held and released this member during publication. */
  start(): boolean {
    this.#askKeep();
    return this.#phase === "live";
  }

  attach(measures: Measures): void {
    if (isObject(this.#created) && isMeasurable(this.#created)) {
      this.#created[attachMeasures](measures);
    }
  }

  dispose(): void {
    if (this.#phase === "disposed") {
      return;
    }
    const wasLive = this.#phase === "live";
    this.#phase = "disposed";
    if (wasLive) {
      this.#endKeep();
      this.#observation?.close();
      disposerOf(this.#created)?.();
    }
  }

  #collect(): void {
    if (this.#phase !== "live" || this.#held > 0) {
      return;
    }
    this.#phase = "collected";
    const store = this.#store;
    this.#frozen =
      store === null ? null : { value: store.get(), version: store.version() };
    this.#observation?.close();
    disposerOf(this.#created)?.();
    this.#host.forget(this.text);
  }

  /**
   * Asks `keep` about an unheld member. Each ask ends once, when the member is held again, collected or disposed: its
   * cancel runs then, and its `collect` does nothing afterwards.
   */
  #askKeep(): void {
    const { keep } = this.#host.spec;
    if (
      keep === undefined ||
      this.#phase !== "live" ||
      this.#held > 0 ||
      this.#endKeep !== releaseNothing
    ) {
      return;
    }
    let ended = false;
    let cancel: ObservedCleanup = releaseNothing;
    const end = () => {
      if (!ended) {
        ended = true;
        this.#endKeep = releaseNothing;
        cancel?.();
      }
    };
    this.#endKeep = end;
    const collect = () => {
      if (!ended) {
        end();
        this.#collect();
      }
    };
    cancel = keep(
      { key: this.key, member: this.view, text: this.text },
      collect
    );
    if (ended) {
      // Collected before `keep` returned its cancel.
      cancel?.();
    }
  }

  #through(attach: () => Unsubscribe, observes: boolean): Unsubscribe {
    if (this.#phase !== "live") {
      return releaseNothing;
    }
    const detach = attach();
    this.#held += 1;
    if (this.#held === 1) {
      this.#endKeep();
    }
    let attached = true;
    const release = () => {
      if (!attached) {
        return;
      }
      attached = false;
      detach();
      this.#held -= 1;
      if (this.#held === 0) {
        this.#askKeep();
      }
    };
    return observes && this.#observation !== null
      ? this.#observation.observe(release)
      : release;
  }

  #storeView(inner: ReadableStore<unknown>, writable: boolean) {
    const reads = {
      get: () => (this.#frozen === null ? inner.get() : this.#frozen.value),
      subscribe: (listener: () => void) =>
        this.#through(() => inner.subscribe(listener), true),
      subscribeCommits: (listener: (commit: Commit) => void) =>
        this.#through(() => inner.subscribeCommits(listener), true),
      version: () =>
        this.#frozen === null ? inner.version() : this.#frozen.version,
    };
    const holds = isHoldableStore(inner)
      ? {
          holdCommits: (listener: (commit: Commit) => void) =>
            this.#through(() => inner.holdCommits(listener), false),
          observeWork: () => this.#through(() => inner.observeWork(), true),
        }
      : {};
    const writes =
      writable && isWritableStore(inner)
        ? {
            set: (next: unknown, options?: WriteOptions) => {
              if (this.#phase === "live") {
                inner.set(next, options);
              }
            },
            update: (
              next: (previous: unknown) => unknown,
              options?: WriteOptions
            ) => {
              if (this.#phase === "live") {
                inner.update(next, options);
              }
            },
          }
        : {};
    return { ...reads, ...holds, ...writes };
  }
}

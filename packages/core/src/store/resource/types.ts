import type { Clock } from "@usespice/scheduling";

import type { Failure } from "@/store/classified-failure";
import type { SuspenseThenable } from "@/store/thenable";
import type {
  CommitKind,
  HoldableStore,
  StoreOptions,
  Unsubscribe,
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

/** A snapshot that is not `loading`; spelled out so separately declared copies relate structurally. */
export type Settled<T> =
  | { readonly status: "ready"; readonly value: T }
  | {
      readonly status: "failed";
      readonly failure: Failure;
      readonly previous?: T;
    }
  | { readonly status: "empty" }
  | { readonly status: "unavailable"; readonly reason: string };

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
  /** Supersedes any read. A quiet refresh keeps the current snapshot until the read settles. */
  readonly refresh: (options?: { readonly quiet?: boolean }) => Promise<void>;
  /** Heals when idle. During a read, requests one quiet follow-up after it settles. */
  readonly invalidate: () => void;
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

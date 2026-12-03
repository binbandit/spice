/** `default` commits publish synchronously (or at the end of a batch); `transition` commits coalesce per microtask. */
export type CommitKind = "default" | "transition";

export interface Commit {
  readonly kind: CommitKind;
  readonly version: number;
}

export type Unsubscribe = () => void;

export interface WriteOptions {
  readonly commit?: CommitKind;
}

/** What an `onObserved` hook returns: the cleanup that runs once demand is gone. */
export type ObservedCleanup = Unsubscribe | undefined;

export interface ReadableStore<T> {
  readonly name: string;
  readonly get: () => T;
  readonly version: () => number;
  /** Counts as an observer. */
  readonly subscribe: (listener: () => void) => Unsubscribe;
  /** Counts as an observer. */
  readonly subscribeCommits: (
    listener: (commit: Commit) => void
  ) => Unsubscribe;
}

export interface HoldableStore<T> extends ReadableStore<T> {
  /** Receives commits without creating demand: never counts as an observer. */
  readonly holdCommits: (listener: (commit: Commit) => void) => Unsubscribe;
  /** Creates demand without a listener. */
  readonly observeWork: () => Unsubscribe;
}

export interface Store<T> extends HoldableStore<T> {
  readonly set: (next: T, options?: WriteOptions) => void;
  readonly update: (change: (previous: T) => T, options?: WriteOptions) => void;
}

export interface DisposableStore<T> extends Store<T> {
  /** Ends observation now, then runs `onDispose`, once. */
  readonly dispose: () => void;
}

export interface StoreOptions {
  readonly name?: string;
  /** Runs when the first observer arrives; its cleanup runs a microtask after the last one leaves. */
  readonly onObserved?: () => ObservedCleanup;
}

export interface DisposableStoreOptions extends StoreOptions {
  readonly onDispose: () => void;
}

// Scheduling contract: Dune's named policies (spec 4.2 `scheduling/boundary.ts`; original
// `orni/scheduling/src/internal/{abort,clock,policies,serial-policy}.ts`). Only `createTaskBoundaryPolicy` and
// `realClock` ship under their own names; the other names here are proposed.
import type { Clock } from "@/impl/types";

export interface Disposable {
  readonly dispose: () => void;
}
export interface SchedulingClock extends Clock {
  readonly schedule: (
    delayMs: number,
    run: () => void,
    options?: { readonly keepEventLoopAlive?: boolean }
  ) => Disposable;
}
export interface BoundaryPolicy {
  readonly name: string;
  /** Runs `fn` once at the boundary unless disposed first. */
  readonly arm: (fn: () => void) => Disposable;
  /** Resolves at the next boundary. */
  readonly settled: () => Promise<void>;
}
export interface DeadlinePolicy {
  readonly name: string;
  readonly run: <T>(
    work: (signal: AbortSignal) => Promise<T> | T,
    signal?: AbortSignal
  ) => Promise<T>;
}
export interface DelayHint {
  readonly kind: "replace" | "minimum";
  readonly delayMs: number;
}
export interface RetryWait {
  readonly elapsed: Promise<void>;
  readonly delayMs: number;
  readonly dispose: () => void;
}
export interface RetryPolicyOptions {
  readonly name: string;
  readonly maxAttempts?: number;
  readonly mode?: "until-signal";
  readonly initialDelayMs: number;
  readonly maxDelayMs: number;
  readonly backoffFactor?: number;
  readonly jitter?: "none" | "equal" | "full";
  readonly random?: () => number;
  readonly shouldRetry?: (error: unknown, attempt: number) => boolean;
  readonly delayHintFrom?: (
    error: unknown,
    attempt: number
  ) => DelayHint | undefined;
  readonly clock?: SchedulingClock;
}
export interface RetryPolicy {
  readonly name: string;
  readonly delayMsFor: (attempt: number, hint?: DelayHint) => number;
  readonly schedule: (
    attempt: number,
    signal?: AbortSignal,
    hint?: DelayHint
  ) => RetryWait;
  readonly runWithRetry: <T>(
    run: (attempt: number, signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal
  ) => Promise<T>;
}
export interface DebouncePolicy {
  readonly name: string;
  readonly wrap: <Args extends unknown[]>(
    fn: (...args: Args) => void
  ) => ((...args: Args) => void) & Disposable;
}
export interface IdlePolicy {
  readonly name: string;
  readonly arm: (fn: () => void) => Disposable & { readonly kick: () => void };
}
export interface TtlPolicy {
  readonly name: string;
  readonly arm: (key: unknown, fn: () => void) => Disposable;
}
export interface SerialPolicy {
  readonly name: string;
  readonly run: <T>(work: () => T | Promise<T>) => Promise<T>;
  readonly runKeyed: <T>(
    key: unknown,
    work: () => T | Promise<T>
  ) => Promise<T>;
  readonly settled: (key?: unknown) => Promise<void>;
}
interface Named {
  readonly name: string;
  readonly clock?: SchedulingClock;
}

export interface SchedulingApi {
  readonly realClock: SchedulingClock;
  readonly createTaskBoundaryPolicy: (
    options: Named & { readonly boundary: "microtask" | "task" }
  ) => BoundaryPolicy;
  readonly createDeadlinePolicy: (
    options: Named & { readonly timeoutMs: number }
  ) => DeadlinePolicy;
  readonly createRetryPolicy: (options: RetryPolicyOptions) => RetryPolicy;
  readonly createDebouncePolicy: (
    options: Named & { readonly delayMs: number }
  ) => DebouncePolicy;
  readonly createIdlePolicy: (
    options: Named & { readonly idleMs: number }
  ) => IdlePolicy;
  readonly createTtlPolicy: (
    options: Named & { readonly ttlMs: number }
  ) => TtlPolicy;
  readonly createSerialPolicy: (options: {
    readonly name: string;
  }) => SerialPolicy;
  /** Calls `listener(reason)` when `signal` aborts (now, if it already has); `dispose` removes the listener. */
  readonly onAbort: (
    signal: AbortSignal | undefined,
    listener: (reason: unknown) => void
  ) => Disposable;
  /**
   * Settles with `work` (a promise or a function returning one) unless `signal` aborts first; on abort it rejects
   * with the reason, or resolves with `onAborted(reason)` when given.
   */
  readonly raceAbort: <T>(
    work: Promise<T> | (() => Promise<T> | T),
    signal?: AbortSignal,
    onAborted?: (reason: unknown) => T
  ) => Promise<T>;
  readonly DeadlineExceededError: abstract new (...args: never[]) => Error & {
    readonly code: string;
    readonly policyName: string;
  };
  readonly RetryExhaustedError: abstract new (...args: never[]) => Error & {
    readonly code: string;
    readonly policyName: string;
    readonly attempts: number;
  };
}

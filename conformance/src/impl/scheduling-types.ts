// Scheduling contract: named timing policies and abort helpers for `@usespice/scheduling`.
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
  /** Runs `fn` once at the boundary unless disposed first; the process stays alive until then. */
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
  /** Whether `runWithRetry` keeps the process alive between attempts. Default true. */
  readonly keepEventLoopAlive?: boolean;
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

/** How a policy that ends on its own reports why; `errorClass` is the cause's Error name, else its typeof. */
export interface StopReport {
  readonly policyName: string;
  readonly reason: string;
  readonly errorClass: string;
}
interface Reporting {
  /** Called when the policy stops on a failure. Defaults to a `console.warn`. */
  readonly report?: (report: StopReport) => void;
}

export type Activity = "focused" | "unfocused" | "hidden";
export interface ActivitySource {
  readonly read: () => Activity;
  /** Calls `listener` with each new activity. */
  readonly subscribe: (listener: (activity: Activity) => void) => Disposable;
}

export interface FrameInfo {
  readonly timestampMs: number;
  /** Time since the first frame, without the time spent parked. */
  readonly elapsedMs: number;
  /** 0 for the first frame, counting up. */
  readonly frame: number;
}
export interface FrameStopped {
  readonly policyName: string;
  readonly reason: "done" | "cancelled" | "run-failed";
  readonly cause?: unknown;
}
export interface FrameLoop extends Disposable {
  readonly cancel: () => void;
  readonly stopped: Promise<FrameStopped>;
}
export interface FramePolicy {
  readonly name: string;
  /** Runs `run` on every animation frame until it returns "done", throws, or the loop is cancelled. */
  readonly arm: (run: (frame: FrameInfo) => unknown) => FrameLoop;
}
export interface FramePolicyOptions extends Named, Reporting {
  /** When frames pause. Default "hidden-or-blurred". */
  readonly park?: "hidden" | "hidden-or-blurred";
}

export interface VideoFrameInfo {
  readonly mediaTime: number;
  readonly presentedFrames: number;
}
export interface VideoFrameSource {
  readonly requestVideoFrameCallback?: (
    callback: (now: number, metadata: VideoFrameInfo) => void
  ) => number;
  readonly cancelVideoFrameCallback?: (handle: number) => void;
}
export type VideoFrameStopped = FrameStopped;
export type VideoFrameLoop = FrameLoop;
export type VideoFramePolicyOptions = Named & Reporting;
export interface VideoFramePolicy {
  readonly name: string;
  readonly arm: (
    video: VideoFrameSource,
    run: (info: VideoFrameInfo) => unknown
  ) => VideoFrameLoop;
}

export interface CadenceStopped {
  readonly policyName: string;
  readonly reason: "disposed" | "tick-failed";
  readonly cause?: unknown;
}
export interface CadenceLoop extends Disposable {
  readonly stopped: Promise<CadenceStopped>;
  /** Ticks now while waiting, or once more if the running tick succeeds. */
  readonly poke: () => void;
}
export interface CadencePolicy {
  readonly name: string;
  readonly start: (
    tick: () => Promise<unknown>,
    signal?: AbortSignal
  ) => CadenceLoop;
}
export interface CadencePolicyOptions extends Named, Reporting {
  readonly intervalMs: number;
  /** Default `intervalMs`; at least `intervalMs`. */
  readonly unfocusedIntervalMs?: number;
  /** At least `intervalMs`, or null to pause while hidden. Default `unfocusedIntervalMs`. */
  readonly hiddenIntervalMs?: number | null;
  /** Retries a failed tick; without one, a failed tick stops the loop. */
  readonly retry?: RetryPolicy;
  /** Default: always focused. */
  readonly activity?: ActivitySource;
  readonly jitter?: "none" | "equal" | "full";
  readonly random?: () => number;
  /** Tick when started. Default true. */
  readonly leading?: boolean;
}

export interface SchedulingApi {
  readonly realClock: SchedulingClock;
  readonly createTaskBoundaryPolicy: (
    options: Named & { readonly boundary: "microtask" | "task" }
  ) => BoundaryPolicy;
  readonly createDeadlinePolicy: (
    options: Named & {
      readonly timeoutMs: number;
      /** Whether `run` keeps the process alive until it settles. Default true. */
      readonly keepEventLoopAlive?: boolean;
    }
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
  // Frame and cadence policies and the document activity source.
  readonly createFramePolicy?: (options: FramePolicyOptions) => FramePolicy;
  readonly createVideoFramePolicy?: (
    options: VideoFramePolicyOptions
  ) => VideoFramePolicy;
  readonly createCadencePolicy?: (
    options: CadencePolicyOptions
  ) => CadencePolicy;
  /** Reads focused, unfocused or hidden from the document's visibility and focus. */
  readonly createDocumentActivity?: () => ActivitySource;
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

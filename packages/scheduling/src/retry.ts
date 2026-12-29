import { abortError, abortReason, onAbort, raceAbort } from "@/abort";
import { checkCount, checkDuration, checkPolicyName } from "@/checks";
import { realClock } from "@/clock";
import type { Clock, Disposable } from "@/clock";
import { RetryExhaustedError } from "@/retry-exhausted-error";
import { TimerSlot } from "@/timer-slot";

/** A server's hint for the next delay: use exactly this, or wait at least this long. */
export interface DelayHint {
  readonly kind: "replace" | "minimum";
  readonly delayMs: number;
}

export interface RetryWait {
  /** Resolves when the delay passed; rejects when disposed or when the signal aborts. */
  readonly elapsed: Promise<void>;
  readonly delayMs: number;
  readonly dispose: () => void;
}

export interface RetryPolicyOptions {
  readonly name: string;
  /** Required unless `mode` is `until-signal`, which retries until the run's signal aborts. */
  readonly maxAttempts?: number;
  readonly mode?: "until-signal";
  readonly initialDelayMs: number;
  readonly maxDelayMs: number;
  /** Each attempt waits this many times longer than the last (default 2). */
  readonly backoffFactor?: number;
  /** How far below the computed delay a wait may land (`equal`: down to half, `full`: down to zero). */
  readonly jitter?: "none" | "equal" | "full";
  readonly random?: () => number;
  readonly shouldRetry?: (error: unknown, attempt: number) => boolean;
  readonly delayHintFrom?: (
    error: unknown,
    attempt: number
  ) => DelayHint | undefined;
  /**
   * Whether `runWithRetry` keeps the process alive while it waits between attempts (default true). Pass false for
   * background work that must not hold a process open.
   */
  readonly keepEventLoopAlive?: boolean;
  readonly clock?: Clock;
}

export interface RetryPolicy {
  readonly name: string;
  /** The delay before retrying after `attempt` (1-based). */
  readonly delayMsFor: (attempt: number, hint?: DelayHint) => number;
  /** Waits out the delay after `attempt`. Like any clock timer, the wait on its own never keeps a process alive. */
  readonly schedule: (
    attempt: number,
    signal?: AbortSignal,
    hint?: DelayHint
  ) => RetryWait;
  /** Runs until a run succeeds, `shouldRetry` declines, attempts run out, or `signal` aborts. */
  readonly runWithRetry: <T>(
    run: (attempt: number, signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal
  ) => Promise<T>;
}

const JITTER_SPREAD = { equal: 0.5, full: 1, none: 0 } as const;

const ignore = (): undefined => undefined;

const nothingToDispose: Disposable = Object.freeze({ dispose: ignore });

// A call, so each check reads the signal now instead of reusing a narrowing from before an await.
const isAborted = (signal: AbortSignal | undefined): signal is AbortSignal =>
  signal?.aborted === true;

const checkShape = (options: RetryPolicyOptions): number => {
  const { initialDelayMs, maxDelayMs, name } = options;
  checkDuration(initialDelayMs, "initialDelayMs");
  checkDuration(maxDelayMs, "maxDelayMs");
  if (maxDelayMs < initialDelayMs) {
    throw new RangeError(`${name}: maxDelayMs must be at least initialDelayMs`);
  }
  const backoff = options.backoffFactor ?? 2;
  if (!Number.isFinite(backoff) || backoff < 1) {
    throw new RangeError(
      `${name}: backoffFactor must be a finite number at least 1`
    );
  }
  return backoff;
};

export const createRetryPolicy = (options: RetryPolicyOptions): RetryPolicy => {
  const { initialDelayMs, maxDelayMs, name } = options;
  checkPolicyName(name);
  const maxAttempts =
    options.mode === "until-signal"
      ? null
      : checkCount(options.maxAttempts, "maxAttempts");
  const backoff = checkShape(options);
  const spread = JITTER_SPREAD[options.jitter ?? "none"];
  const clock = options.clock ?? realClock;
  const random = options.random ?? Math.random;
  const shouldRetry = options.shouldRetry ?? (() => true);
  // Somebody awaits the run, and between attempts nothing but the wait's timer stands for it.
  const keepAliveBetweenAttempts = options.keepEventLoopAlive ?? true;

  // The window a delay is drawn from: the backoff delay with jitter below it, moved by a hint, never past the cap.
  const window = (
    attempt: number,
    hint: DelayHint | undefined
  ): { readonly low: number; readonly high: number } => {
    const high = Math.min(
      maxDelayMs,
      initialDelayMs * Math.min(backoff ** (attempt - 1), Number.MAX_VALUE)
    );
    const low = high * (1 - spread);
    if (hint === undefined) {
      return { high, low };
    }
    if (hint.kind === "replace") {
      const exact = Math.min(maxDelayMs, hint.delayMs);
      return { high: exact, low: exact };
    }
    return {
      high: Math.min(maxDelayMs, Math.max(high, hint.delayMs * (1 + spread))),
      low: Math.min(maxDelayMs, Math.max(low, hint.delayMs)),
    };
  };

  const delayMsFor = (attempt: number, hint?: DelayHint): number => {
    checkCount(attempt, "attempt");
    if (hint !== undefined) {
      checkDuration(hint.delayMs, "hint.delayMs");
    }
    const { high, low } = window(attempt, hint);
    return high > low ? low + random() * (high - low) : low;
  };

  const startWait = (
    attempt: number,
    signal: AbortSignal | undefined,
    hint: DelayHint | undefined,
    keepEventLoopAlive: boolean
  ): RetryWait => {
    const delayMs = delayMsFor(attempt, hint);
    const waiting = Promise.withResolvers<undefined>();
    // A wait nobody awaits may still be cancelled; that must not surface as an unhandled rejection.
    waiting.promise.catch(ignore);
    if (signal?.aborted === true) {
      // Already cancelled: nothing to wait for, and no timer or listener to undo.
      waiting.reject(abortReason(signal, name));
      return { delayMs, dispose: ignore, elapsed: waiting.promise };
    }
    // Whichever of the timer and the abort comes first settles the wait and undoes the other. The slot also
    // drops a timer that arrives after the abort.
    const timer = new TimerSlot();
    let listening: Disposable = nothingToDispose;
    let open = true;
    const settle = (): boolean => {
      if (!open) {
        return false;
      }
      open = false;
      timer.dispose();
      listening.dispose();
      return true;
    };
    const cancel = (reason: unknown): void => {
      if (settle()) {
        waiting.reject(reason);
      }
    };
    listening = onAbort(signal, (reason) => cancel(reason ?? abortError(name)));
    timer.arm(
      clock.schedule(
        delayMs,
        () => {
          if (settle()) {
            waiting.resolve(undefined);
          }
        },
        { keepEventLoopAlive }
      )
    );
    return {
      delayMs,
      dispose: () => cancel(abortError(name)),
      elapsed: waiting.promise,
    };
  };

  const runWithRetry = <T>(
    run: (attempt: number, signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> => {
    if (maxAttempts === null && signal === undefined) {
      return Promise.reject(
        new TypeError(
          `${name}: runWithRetry needs the signal that ends an until-signal policy`
        )
      );
    }
    const runSignal = signal ?? new AbortController().signal;
    const attempt = async (count: number): Promise<T> => {
      if (isAborted(signal)) {
        throw abortReason(signal, name);
      }
      try {
        return await raceAbort(() => run(count, runSignal), signal);
      } catch (error) {
        if (isAborted(signal)) {
          throw abortReason(signal, name);
        }
        if (!shouldRetry(error, count)) {
          throw error;
        }
        if (maxAttempts !== null && count >= maxAttempts) {
          throw new RetryExhaustedError(name, count, { cause: error });
        }
        const wait = startWait(
          count,
          signal,
          options.delayHintFrom?.(error, count),
          keepAliveBetweenAttempts
        );
        try {
          await wait.elapsed;
        } finally {
          wait.dispose();
        }
        return attempt(count + 1);
      }
    };
    return attempt(1);
  };

  return Object.freeze({
    delayMsFor,
    name,
    runWithRetry,
    schedule: (attempt: number, signal?: AbortSignal, hint?: DelayHint) =>
      startWait(attempt, signal, hint, false),
  });
};

import { abortReason, onAbort, raceAbort } from "@/abort";
import { checkDuration, checkPolicyName } from "@/checks";
import { realClock } from "@/clock";
import type { Clock } from "@/clock";
import { DeadlineExceededError } from "@/deadline-exceeded-error";

export interface DeadlinePolicy {
  readonly name: string;
  /**
   * Runs `work` with a signal that aborts at the deadline (with `DeadlineExceededError`) or when `signal` aborts
   * (with its reason), and rejects with that reason without waiting for the work.
   */
  readonly run: <T>(
    work: (signal: AbortSignal) => Promise<T> | T,
    signal?: AbortSignal
  ) => Promise<T>;
}

export const createDeadlinePolicy = (options: {
  readonly name: string;
  readonly timeoutMs: number;
  /**
   * Whether `run` keeps the process alive until it settles, at the latest at the deadline (default true). Pass false
   * for background work that must not hold a process open.
   */
  readonly keepEventLoopAlive?: boolean;
  readonly clock?: Clock;
}): DeadlinePolicy => {
  const { name, timeoutMs } = options;
  checkPolicyName(name);
  checkDuration(timeoutMs, "timeoutMs");
  const clock = options.clock ?? realClock;
  // Somebody awaits the run, and hung work may hold nothing open itself.
  const keepEventLoopAlive = options.keepEventLoopAlive ?? true;
  return Object.freeze({
    name,
    run: async <T>(
      work: (signal: AbortSignal) => Promise<T> | T,
      signal?: AbortSignal
    ): Promise<T> => {
      if (signal?.aborted === true) {
        throw abortReason(signal, name);
      }
      // One controller carries both ways to end: the deadline and the caller's signal.
      const controller = new AbortController();
      const forwarding = onAbort(signal, (reason) => controller.abort(reason));
      const deadline = clock.schedule(
        timeoutMs,
        () => controller.abort(new DeadlineExceededError(name)),
        { keepEventLoopAlive }
      );
      try {
        return await raceAbort(
          () => work(controller.signal),
          controller.signal
        );
      } finally {
        deadline.dispose();
        forwarding.dispose();
      }
    },
  });
};

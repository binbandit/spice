import type { Disposable } from "@/clock";

const nothingToRemove: Disposable = Object.freeze({
  dispose: () => {
    // there was no listener to remove
  },
});

/** The error a policy rejects with when it is cancelled without a reason of its own. */
export const abortError = (policyName: string): Error => {
  const error = new Error(`Operation aborted for ${policyName}`);
  error.name = "AbortError";
  return error;
};

/** What a signal aborted with, or a policy's own abort error. */
export const abortReason = (signal: AbortSignal, policyName: string): unknown =>
  signal.reason ?? abortError(policyName);

/** Calls `listener(reason)` when `signal` aborts, at once when it already has; `dispose` removes the listener. */
export const onAbort = (
  signal: AbortSignal | undefined,
  listener: (reason: unknown) => void
): Disposable => {
  if (signal === undefined) {
    return nothingToRemove;
  }
  if (signal.aborted) {
    listener(signal.reason);
    return nothingToRemove;
  }
  const handle = () => listener(signal.reason);
  signal.addEventListener("abort", handle, { once: true });
  return { dispose: () => signal.removeEventListener("abort", handle) };
};

const aborted: unique symbol = Symbol("aborted");

/**
 * Settles with `work` (a promise, or a function started only if `signal` has not aborted) unless `signal` aborts
 * first; then it rejects with the reason, or resolves with `onAborted(reason)` when given.
 */
export const raceAbort = async <T>(
  work: Promise<T> | (() => Promise<T> | T),
  signal?: AbortSignal,
  onAborted?: (reason: unknown) => T
): Promise<T> => {
  const settleAborted = (reason: unknown): T => {
    if (onAborted === undefined) {
      throw reason;
    }
    return onAborted(reason);
  };
  if (signal?.aborted === true) {
    return settleAborted(signal.reason);
  }
  const running =
    typeof work === "function" ? (async () => await work())() : work;
  const abortion = Promise.withResolvers<typeof aborted>();
  const listening = onAbort(signal, () => abortion.resolve(aborted));
  try {
    const outcome = await Promise.race([running, abortion.promise]);
    if (outcome === aborted) {
      return settleAborted(signal?.reason);
    }
    return outcome;
  } finally {
    listening.dispose();
  }
};

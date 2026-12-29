import { checkPolicyName } from "@/checks";
import { realClock } from "@/clock";
import type { Clock, Disposable } from "@/clock";

export interface BoundaryPolicy {
  readonly name: string;
  /** Runs `fn` once at the boundary unless disposed first; the process stays alive until then. */
  readonly arm: (fn: () => void) => Disposable;
  /** Resolves at the next boundary. */
  readonly settled: () => Promise<void>;
}

const armMicrotask = (fn: () => void): Disposable => {
  let armed = true;
  queueMicrotask(() => {
    if (armed) {
      armed = false;
      fn();
    }
  });
  return {
    dispose: () => {
      armed = false;
    },
  };
};

/**
 * A named point where deferred work runs: the end of the current microtask queue, or the next task (a zero-delay
 * timer on `clock`). Names identify the boundaries in traces, like the store runtime's `store.notify`.
 */
export const createTaskBoundaryPolicy = (options: {
  readonly name: string;
  readonly boundary: "microtask" | "task";
  readonly clock?: Clock;
}): BoundaryPolicy => {
  checkPolicyName(options.name);
  const clock = options.clock ?? realClock;
  const arm =
    options.boundary === "microtask"
      ? armMicrotask
      : (fn: () => void) => clock.schedule(0, fn, { keepEventLoopAlive: true });
  return Object.freeze({
    arm,
    name: options.name,
    settled: () => {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      arm(() => resolve(undefined));
      return promise;
    },
  });
};

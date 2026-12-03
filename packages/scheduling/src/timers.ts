import { checkDuration, checkPolicyName } from "@/checks";
import { realClock } from "@/clock";
import type { Clock, Disposable } from "@/clock";
import { TimerSlot } from "@/timer-slot";

export interface DebouncePolicy {
  readonly name: string;
  /** Calls `fn` with the latest arguments once calls stop for `delayMs`; `dispose` drops a pending call. */
  readonly wrap: <Args extends unknown[]>(
    fn: (...args: Args) => void
  ) => ((...args: Args) => void) & Disposable;
}

export interface IdlePolicy {
  readonly name: string;
  /** Calls `fn` once `idleMs` passes without a `kick`. */
  readonly arm: (fn: () => void) => Disposable & { readonly kick: () => void };
}

export interface TtlPolicy {
  readonly name: string;
  /** Calls `fn` after `ttlMs`; arming a key again replaces its timer, and an older handle's dispose is inert. */
  readonly arm: (key: unknown, fn: () => void) => Disposable;
}

interface TimerOptions {
  readonly name: string;
  readonly clock?: Clock;
}

export const createDebouncePolicy = (
  options: TimerOptions & { readonly delayMs: number }
): DebouncePolicy => {
  checkPolicyName(options.name);
  checkDuration(options.delayMs, "delayMs");
  const clock = options.clock ?? realClock;
  return Object.freeze({
    name: options.name,
    wrap: <Args extends unknown[]>(fn: (...args: Args) => void) => {
      const slot = new TimerSlot();
      const debounced = (...args: Args) => {
        slot.arm(
          clock.schedule(options.delayMs, () => {
            slot.fired();
            fn(...args);
          })
        );
      };
      return Object.assign(debounced, { dispose: () => slot.dispose() });
    },
  });
};

export const createIdlePolicy = (
  options: TimerOptions & { readonly idleMs: number }
): IdlePolicy => {
  checkPolicyName(options.name);
  checkDuration(options.idleMs, "idleMs");
  const clock = options.clock ?? realClock;
  return Object.freeze({
    arm: (fn: () => void) => {
      const slot = new TimerSlot();
      const restart = () => {
        slot.arm(
          clock.schedule(options.idleMs, () => {
            slot.fired();
            fn();
          })
        );
      };
      restart();
      return { dispose: () => slot.dispose(), kick: restart };
    },
    name: options.name,
  });
};

export const createTtlPolicy = (
  options: TimerOptions & { readonly ttlMs: number }
): TtlPolicy => {
  checkPolicyName(options.name);
  checkDuration(options.ttlMs, "ttlMs");
  const clock = options.clock ?? realClock;
  const timers = new Map<unknown, Disposable>();
  return Object.freeze({
    arm: (key: unknown, fn: () => void) => {
      timers.get(key)?.dispose();
      const timer = clock.schedule(options.ttlMs, () => {
        timers.delete(key);
        fn();
      });
      timers.set(key, timer);
      return {
        dispose: () => {
          if (timers.get(key) === timer) {
            timers.delete(key);
            timer.dispose();
          }
        },
      };
    },
    name: options.name,
  });
};

import { checkDuration } from "@/checks";

export interface Disposable {
  readonly dispose: () => void;
}

/** Time and timers behind one seam, so tests and schedulers can substitute their own. */
export interface Clock {
  /** Wall-clock milliseconds. */
  readonly now: () => number;
  /** Milliseconds that never go backwards; freshness windows and timers use this. */
  readonly monotonicNow: () => number;
  /** Runs `run` once after `delayMs` unless disposed first. Timers do not keep a process alive unless asked. */
  readonly schedule: (
    delayMs: number,
    run: () => void,
    options?: { readonly keepEventLoopAlive?: boolean }
  ) => Disposable;
}

// setTimeout overflows past 2^31 - 1 ms and fires at once, so longer delays run as a chain of segments.
const LONGEST_TIMER_MS = 2_147_483_647;

/** The host timer functions a clock runs on. */
export interface Timers<Handle> {
  readonly set: (run: () => void, delayMs: number) => Handle;
  readonly clear: (handle: Handle) => void;
  /** Lets the process exit while the timer is pending (Node and Bun); absent elsewhere. */
  readonly release?: (handle: Handle) => void;
}

/** A clock on `timers`, with validated delays and segmented long ones. */
export const clockOn = <Handle>(timers: Timers<Handle>): Clock => ({
  monotonicNow: () => performance.now(),
  now: () => Date.now(),
  schedule: (delayMs, run, options) => {
    checkDuration(delayMs, "delayMs");
    let remainingMs = delayMs;
    let live = true;
    const startSegment = (): Handle => {
      const segmentMs = Math.min(remainingMs, LONGEST_TIMER_MS);
      remainingMs -= segmentMs;
      const segment = timers.set(() => {
        if (!live) {
          return;
        }
        if (remainingMs > 0) {
          handle = startSegment();
          return;
        }
        live = false;
        run();
      }, segmentMs);
      if (options?.keepEventLoopAlive !== true) {
        timers.release?.(segment);
      }
      return segment;
    };
    let handle = startSegment();
    return {
      dispose: () => {
        if (live) {
          live = false;
          timers.clear(handle);
        }
      },
    };
  },
});

const unref = (handle: ReturnType<typeof setTimeout>): void => {
  if (
    typeof handle === "object" &&
    handle !== null &&
    "unref" in handle &&
    typeof handle.unref === "function"
  ) {
    handle.unref();
  }
};

export const realClock: Clock = clockOn({
  clear: (handle) => clearTimeout(handle),
  release: unref,
  set: (run, delayMs) => setTimeout(run, delayMs),
});

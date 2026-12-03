/** Time and timers behind one seam, so tests and schedulers can substitute their own. */
export interface Clock {
  /** Wall-clock milliseconds. */
  readonly now: () => number;
  /** Milliseconds that never go backwards; freshness windows use this. */
  readonly monotonicNow: () => number;
  readonly schedule: (
    delayMs: number,
    run: () => void
  ) => { readonly dispose: () => void };
}

export const realClock: Clock = {
  monotonicNow: () => performance.now(),
  now: () => Date.now(),
  schedule: (delayMs, run) => {
    const handle = setTimeout(run, delayMs);
    return { dispose: () => clearTimeout(handle) };
  },
};

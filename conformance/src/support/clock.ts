import type { Clock } from "@/impl/types";

const nothingScheduled = {
  dispose: () => {
    // the manual clock never runs scheduled work
  },
};

/** A manual clock: time moves only through `advance`, and nothing scheduled ever runs. */
export const manualClock = (): Clock & {
  readonly advance: (ms: number) => void;
} => {
  let now = 0;
  return {
    advance: (ms) => {
      now += ms;
    },
    monotonicNow: () => now,
    now: () => now,
    schedule: () => nothingScheduled,
  };
};

interface Timer {
  readonly at: number;
  readonly order: number;
  readonly run: () => void;
  active: boolean;
}

/** A manual clock whose scheduled work runs, in due order, as `advance` moves time past it. */
export const timerClock = () => {
  let now = 0;
  let order = 0;
  const timers: Timer[] = [];
  const delays: number[] = [];
  const keepsAlive: boolean[] = [];
  const clock = {
    /** Moves time forward by `ms`, running every timer that falls due (including ones they schedule). */
    advance: (ms: number) => {
      const until = now + ms;
      for (;;) {
        const [due] = timers
          .filter((timer) => timer.active && timer.at <= until)
          .toSorted((a, b) => a.at - b.at || a.order - b.order);
        if (due === undefined) {
          break;
        }
        due.active = false;
        now = due.at;
        due.run();
      }
      now = until;
    },
    /** Every delay passed to `schedule`, in call order. */
    delays,
    /** Whether each `schedule` call asked to keep the process alive, in call order. */
    keepsAlive,
    monotonicNow: () => now,
    now: () => now,
    pending: () => timers.filter((timer) => timer.active).length,
    schedule: (
      delayMs: number,
      run: () => void,
      options?: { readonly keepEventLoopAlive?: boolean }
    ) => {
      delays.push(delayMs);
      keepsAlive.push(options?.keepEventLoopAlive === true);
      order += 1;
      const timer: Timer = { active: true, at: now + delayMs, order, run };
      timers.push(timer);
      return {
        dispose: () => {
          timer.active = false;
        },
      };
    },
  };
  return clock;
};

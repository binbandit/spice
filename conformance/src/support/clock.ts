import type { Clock } from "@/impl/types";

const nothingScheduled = {
  dispose: () => {
    // the manual clock never runs scheduled work
  },
};

/** A manual clock: time moves only through `advance`. */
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

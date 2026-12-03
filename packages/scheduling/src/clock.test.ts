// The real clock beyond the suite: delays longer than setTimeout can hold, on fake host timers.
import { expect, test } from "bun:test";

import { clockOn } from "@/clock";

const LONGEST_TIMER_MS = 2_147_483_647;

test("a delay past setTimeout's limit runs as a chain of segments and fires once, at the end", () => {
  const segments: { readonly delay: number; readonly run: () => void }[] = [];
  const cleared: number[] = [];
  const clock = clockOn({
    clear: (handle: number) => cleared.push(handle),
    set: (run, delay) => segments.push({ delay, run }),
  });
  let fired = 0;
  clock.schedule(LONGEST_TIMER_MS * 2 + 5, () => {
    fired += 1;
  });
  for (const expected of [0, 0, 1]) {
    segments.at(-1)?.run();
    expect(fired).toBe(expected);
  }
  expect(segments.map((segment) => segment.delay)).toEqual([
    LONGEST_TIMER_MS,
    LONGEST_TIMER_MS,
    5,
  ]);

  const cancelled = clock.schedule(LONGEST_TIMER_MS + 1, () => {
    fired += 1;
  });
  segments.at(-1)?.run();
  cancelled.dispose();
  segments.at(-1)?.run();
  expect([fired, cleared]).toEqual([1, [5]]);
});

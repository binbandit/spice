// A retry wait for a task that was already cancelled (review B3).
import { expect, test } from "bun:test";

import { realClock } from "@/clock";
import { createRetryPolicy } from "@/retry";

const policy = () =>
  createRetryPolicy({
    initialDelayMs: 10,
    maxAttempts: 3,
    maxDelayMs: 10,
    name: "retry",
  });

test("schedule with an already-aborted signal rejects with the signal's reason instead of throwing", async () => {
  const controller = new AbortController();
  const reason = new Error("gone");
  controller.abort(reason);
  const wait = policy().schedule(1, controller.signal);
  await expect(wait.elapsed).rejects.toBe(reason);
  wait.dispose();
});

test("aborting a pending wait rejects it, and the timer never resolves it afterwards", async () => {
  const controller = new AbortController();
  const wait = policy().schedule(1, controller.signal);
  controller.abort(new Error("stop"));
  await expect(wait.elapsed).rejects.toThrow("stop");
});

test("a wait cancelled while the clock is still scheduling it leaves no timer behind", async () => {
  const controller = new AbortController();
  const timers = new Set<object>();
  const wait = createRetryPolicy({
    clock: {
      ...realClock,
      schedule: () => {
        const timer = { dispose: () => timers.delete(timer) };
        timers.add(timer);
        controller.abort(new Error("stop"));
        return timer;
      },
    },
    initialDelayMs: 10,
    maxAttempts: 3,
    maxDelayMs: 10,
    name: "retry",
  }).schedule(1, controller.signal);
  await expect(wait.elapsed).rejects.toThrow("stop");
  expect(timers.size).toBe(0);
});

// A retry wait for a task that was already cancelled (review B3).
import { expect, test } from "bun:test";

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

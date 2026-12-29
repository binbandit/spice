// Cadence policies: a named polling loop whose interval follows the window's activity (focused, unfocused,
// hidden), with jitter, retries through a retry policy, pokes, and a report when a tick fails, plus the document's
// activity source.

import { afterEach, describe, expect, spyOn, test } from "bun:test";

import type {
  Activity,
  ActivitySource,
  CadenceLoop,
  CadencePolicyOptions,
} from "@/impl/scheduling-types";
import { deferred, flushMicrotasks } from "@/support/async";
import type { BrowserStage } from "@/support/browser-stage";
import { browserStage } from "@/support/browser-stage";
import { timerClock } from "@/support/clock";
import { required } from "@/support/required";
import { scheduling } from "@/support/scheduling";

const { createRetryPolicy } = scheduling;
const createCadencePolicy = required(
  scheduling.createCadencePolicy,
  "scheduling.createCadencePolicy"
);
const createDocumentActivity = required(
  scheduling.createDocumentActivity,
  "scheduling.createDocumentActivity"
);

const live: CadenceLoop[] = [];
const stages: BrowserStage[] = [];
afterEach(() => {
  for (const loop of live.splice(0)) {
    loop.dispose();
  }
  for (const stage of stages.splice(0)) {
    stage.restore();
  }
});
const stageOf = () => {
  const stage = browserStage();
  stages.push(stage);
  return stage;
};

/** An activity source the test sets by hand. */
const manualActivity = (initial: Activity) => {
  let current = initial;
  const listeners = new Set<(activity: Activity) => void>();
  return {
    listeners: () => listeners.size,
    read: () => current,
    set: (next: Activity) => {
      current = next;
      for (const listener of listeners) {
        listener(next);
      }
    },
    setSilently: (next: Activity) => {
      current = next;
    },
    subscribe: (listener: (activity: Activity) => void) => {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
  } satisfies ActivitySource & Record<string, unknown>;
};

type TickResult = "ok" | Error;

/**
 * Starts a cadence on a timer clock and lets its leading tick settle. Each tick records the clock time and settles
 * with the next queued result (default ok); `advance` moves the clock and lets settled ticks reschedule.
 */
const cadence = async (
  options: Omit<CadencePolicyOptions, "clock" | "name"> & {
    readonly name?: string;
  },
  signal?: AbortSignal
) => {
  const clock = timerClock();
  const ticks: number[] = [];
  const results: TickResult[] = [];
  const policy = createCadencePolicy({
    name: "test.cadence",
    ...options,
    clock,
  });
  const loop = policy.start(() => {
    ticks.push(clock.now());
    const result = results.shift() ?? "ok";
    return result === "ok" ? Promise.resolve() : Promise.reject(result);
  }, signal);
  live.push(loop);
  const advance = async (ms: number) => {
    clock.advance(ms);
    await flushMicrotasks();
  };
  await flushMicrotasks();
  return { advance, clock, loop, results, ticks };
};

const create = (options: Partial<CadencePolicyOptions>) => () =>
  createCadencePolicy({ intervalMs: 1000, name: "test.poll", ...options });

describe("cadence options", () => {
  test("a cadence needs a valid name and positive intervals, none shorter than intervalMs", () => {
    expect(create({ name: "Poll" })).toThrow(
      'name must be lowercase segments joined by "-" or ".", got "Poll"'
    );
    expect(create({ intervalMs: 0 })).toThrow(RangeError);
    expect(create({ intervalMs: 0 })).toThrow(
      "test.poll: intervalMs must be greater than 0"
    );
    expect(create({ intervalMs: -1 })).toThrow(
      "intervalMs must be a finite non-negative number"
    );
    expect(create({ intervalMs: Number.NaN })).toThrow(
      "intervalMs must be a finite non-negative number"
    );
    expect(create({ unfocusedIntervalMs: 999 })).toThrow(
      "test.poll: unfocusedIntervalMs must be at least intervalMs"
    );
    expect(create({ hiddenIntervalMs: 500 })).toThrow(
      "test.poll: hiddenIntervalMs must be at least intervalMs"
    );
    expect(create({ hiddenIntervalMs: 0 })).toThrow(
      "test.poll: hiddenIntervalMs must be greater than 0"
    );
    expect(create({ hiddenIntervalMs: null })().name).toBe("test.poll");
  });
});

describe("ticking", () => {
  test("it ticks at once, then one interval after each tick settles", async () => {
    const run = await cadence({ intervalMs: 1000 });
    expect(run.ticks).toEqual([0]);
    await run.advance(999);
    expect(run.ticks).toEqual([0]);
    await run.advance(1);
    await run.advance(1000);
    expect(run.ticks).toEqual([0, 1000, 2000]);
  });

  test("leading: false waits one interval before the first tick", async () => {
    const run = await cadence({ intervalMs: 1000, leading: false });
    expect(run.ticks).toEqual([]);
    await run.advance(1000);
    expect(run.ticks).toEqual([1000]);
  });

  test("the interval counts from when a tick settles, not when it started", async () => {
    const clock = timerClock();
    const ticks: number[] = [];
    const slow = deferred<undefined>();
    const loop = createCadencePolicy({
      clock,
      intervalMs: 1000,
      name: "test.slow-tick",
    }).start(() => {
      ticks.push(clock.now());
      return ticks.length === 1 ? slow.promise : Promise.resolve();
    });
    live.push(loop);
    clock.advance(300);
    slow.resolve(undefined);
    await flushMicrotasks();
    clock.advance(999);
    expect(ticks).toEqual([0]);
    clock.advance(1);
    expect(ticks).toEqual([0, 1300]);
  });

  test("jitter stretches each interval by a random share: equal up to half, full up to all of it", async () => {
    const full = await cadence({
      intervalMs: 1000,
      jitter: "full",
      random: () => 0.5,
    });
    await full.advance(1499);
    expect(full.ticks).toEqual([0]);
    await full.advance(1);
    expect(full.ticks).toEqual([0, 1500]);

    const equal = await cadence({
      intervalMs: 1000,
      jitter: "equal",
      random: () => 0.5,
    });
    await equal.advance(1250);
    expect(equal.ticks).toEqual([0, 1250]);

    const none = await cadence({ intervalMs: 1000, random: () => 0.5 });
    await none.advance(1000);
    expect(none.ticks).toEqual([0, 1000]);
  });
});

describe("activity", () => {
  const intervals = {
    hiddenIntervalMs: 20_000,
    intervalMs: 1000,
    unfocusedIntervalMs: 5000,
  };

  test("an activity change reschedules the wait from the last tick", async () => {
    const activity = manualActivity("focused");
    const run = await cadence({ ...intervals, activity });
    await run.advance(500);
    activity.set("unfocused");
    await run.advance(4499);
    expect(run.ticks).toEqual([0]);
    await run.advance(1);
    expect(run.ticks).toEqual([0, 5000]);

    await run.advance(600);
    activity.set("focused");
    await run.advance(399);
    expect(run.ticks).toEqual([0, 5000]);
    await run.advance(1);
    expect(run.ticks).toEqual([0, 5000, 6000]);
  });

  test("returning to an activity whose interval has already passed ticks at once", async () => {
    const activity = manualActivity("hidden");
    const run = await cadence({ ...intervals, activity });
    await run.advance(3000);
    expect(run.ticks).toEqual([0]);
    activity.set("focused");
    expect(run.ticks).toEqual([0, 3000]);
  });

  test("hiddenIntervalMs: null pauses while hidden; hiddenIntervalMs defaults to the unfocused interval", async () => {
    const paused = manualActivity("focused");
    const run = await cadence({
      activity: paused,
      hiddenIntervalMs: null,
      intervalMs: 1000,
    });
    paused.set("hidden");
    await run.advance(60_000);
    expect(run.ticks).toEqual([0]);
    paused.set("unfocused");
    expect(run.ticks).toEqual([0, 60_000]);

    const hidden = manualActivity("hidden");
    const defaulted = await cadence({
      activity: hidden,
      intervalMs: 1000,
      unfocusedIntervalMs: 5000,
    });
    await defaulted.advance(4999);
    expect(defaulted.ticks).toEqual([0]);
    await defaulted.advance(1);
    expect(defaulted.ticks).toEqual([0, 5000]);
  });

  test("without an activity source the cadence counts as focused, whatever the document says", async () => {
    const stage = stageOf();
    stage.hide();
    stage.blur();
    const run = await cadence({ hiddenIntervalMs: null, intervalMs: 1000 });
    await run.advance(1000);
    expect(run.ticks).toEqual([0, 1000]);
  });

  test("with the document's activity, a blurred window ticks at the unfocused interval", async () => {
    const stage = stageOf();
    const run = await cadence({
      activity: createDocumentActivity(),
      ...intervals,
    });
    stage.blur();
    await run.advance(1000);
    expect(run.ticks).toEqual([0]);
    await run.advance(4000);
    expect(run.ticks).toEqual([0, 5000]);
  });
});

describe("failures", () => {
  test("without a retry policy a failed tick stops the cadence with tick-failed and reports it", async () => {
    const reports: unknown[] = [];
    const error = new RangeError("poll failed");
    const run = await cadence({
      intervalMs: 1000,
      name: "test.fails",
      report: (report) => reports.push(report),
    });
    run.results.push(error);
    await run.advance(1000);
    expect(run.ticks).toEqual([0, 1000]);
    expect(await run.loop.stopped).toEqual({
      cause: error,
      policyName: "test.fails",
      reason: "tick-failed",
    });
    expect(reports).toEqual([
      {
        errorClass: "RangeError",
        policyName: "test.fails",
        reason: "tick-failed",
      },
    ]);
    await run.advance(5000);
    expect(run.ticks).toEqual([0, 1000]);
  });

  test("a tick that throws instead of rejecting fails the same way", async () => {
    const error = new Error("sync failure");
    const reports: unknown[] = [];
    const loop = createCadencePolicy({
      intervalMs: 1000,
      name: "test.throws",
      report: (report) => reports.push(report),
    }).start(() => {
      throw error;
    });
    live.push(loop);
    expect(await loop.stopped).toEqual({
      cause: error,
      policyName: "test.throws",
      reason: "tick-failed",
    });
    expect(reports).toHaveLength(1);
  });

  test("without a report, a failed tick warns on the console", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {
      // the warning under test
    });
    try {
      const run = await cadence({ intervalMs: 1000, name: "test.warns" });
      run.results.push(new Error("down"));
      await run.advance(1000);
      await run.loop.stopped;
      expect(warn.mock.calls).toEqual([
        ["[scheduling] test.warns stopped: tick-failed (Error)"],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  test("with a retry policy a failed tick retries after the policy's backoff, which a success resets", async () => {
    const clock = timerClock();
    const ticks: number[] = [];
    const results: TickResult[] = [
      "ok",
      new Error("one"),
      new Error("two"),
      "ok",
      new Error("three"),
    ];
    const loop = createCadencePolicy({
      clock,
      intervalMs: 1000,
      name: "test.retries",
      retry: createRetryPolicy({
        clock,
        initialDelayMs: 100,
        maxDelayMs: 1000,
        mode: "until-signal",
        name: "test.retries.backoff",
      }),
    }).start(() => {
      ticks.push(clock.now());
      const result = results.shift() ?? "ok";
      return result === "ok" ? Promise.resolve() : Promise.reject(result);
    });
    live.push(loop);
    const advance = async (ms: number) => {
      clock.advance(ms);
      await flushMicrotasks();
    };
    await flushMicrotasks();
    await advance(1000);
    await advance(100);
    await advance(200);
    await advance(1000);
    await advance(100);
    expect(ticks).toEqual([0, 1000, 1100, 1300, 2300, 2400]);
    // Neither the intervals nor the backoff keep the process alive.
    expect(clock.keepsAlive).not.toContain(true);
  });
});

const retryingCadence = () => {
  const activity = manualActivity("focused");
  const clock = timerClock();
  const ticks: number[] = [];
  const first = deferred<void>();
  const loop = createCadencePolicy({
    activity,
    clock,
    hiddenIntervalMs: null,
    intervalMs: 1000,
    name: "test.poll",
    retry: createRetryPolicy({
      clock,
      initialDelayMs: 100,
      maxDelayMs: 1000,
      mode: "until-signal",
      name: "test.backoff",
    }),
  }).start(() => {
    ticks.push(clock.now());
    return ticks.length === 1 ? first.promise : Promise.resolve();
  });
  live.push(loop);
  const fail = async () => {
    first.reject(new Error("offline"));
    await flushMicrotasks();
  };
  return { activity, clock, fail, loop, ticks };
};

describe("pausing and poking retries", () => {
  test("a failure while paused starts no timer and retries once on reveal", async () => {
    const { activity, clock, fail, ticks } = retryingCadence();
    activity.set("hidden");
    await fail();
    expect(clock.delays).toEqual([]);
    clock.advance(500);
    activity.set("hidden");
    expect(ticks).toEqual([0]);
    activity.set("unfocused");
    await flushMicrotasks();
    activity.set("focused");
    expect(ticks).toEqual([0, 500]);
    clock.advance(1000);
    expect(ticks).toEqual([0, 500, 1500]);
  });

  test("pausing cancels backoff and an early reveal retries immediately, only once", async () => {
    const { activity, clock, fail, ticks } = retryingCadence();
    await fail();
    clock.advance(25);
    activity.set("unfocused");
    expect(clock.delays).toEqual([100]);
    activity.set("hidden");
    expect(clock.pending()).toBe(0);
    clock.advance(25);
    activity.set("focused");
    activity.set("focused");
    await flushMicrotasks();
    clock.advance(50);
    await flushMicrotasks();
    expect(ticks).toEqual([0, 50]);
  });

  test("backoff expiry rechecks activity even before the pause notification arrives", async () => {
    const { activity, clock, fail, ticks } = retryingCadence();
    await fail();
    clock.advance(100);
    activity.setSilently("hidden");
    await flushMicrotasks();
    expect(ticks).toEqual([0]);
    clock.advance(10);
    activity.set("focused");
    expect(ticks).toEqual([0, 110]);
  });

  test("pokes during a failing tick neither skip backoff nor leak into the retry", async () => {
    const { clock, fail, loop, ticks } = retryingCadence();
    loop.poke();
    loop.poke();
    await fail();
    clock.advance(99);
    await flushMicrotasks();
    expect(ticks).toEqual([0]);
    clock.advance(1);
    await flushMicrotasks();
    expect(ticks).toEqual([0, 100]);
    expect(clock.delays).toEqual([100, 1000]);
  });

  test.each(["focused", "hidden"] as const)(
    "poke runs a waiting retry immediately while %s",
    async (state) => {
      const { activity, clock, fail, loop, ticks } = retryingCadence();
      await fail();
      activity.set(state);
      clock.advance(10);
      loop.poke();
      expect(ticks).toEqual([0, 10]);
      await flushMicrotasks();
      activity.set("focused");
      clock.advance(100);
      await flushMicrotasks();
      expect(ticks).toEqual([0, 10]);
    }
  );

  test("disposal while a paused retry is due drops the retry and its subscription", async () => {
    const { activity, clock, fail, loop, ticks } = retryingCadence();
    activity.set("hidden");
    await fail();
    loop.dispose();
    expect(activity.listeners()).toBe(0);
    activity.set("focused");
    clock.advance(1000);
    expect(await loop.stopped).toEqual({
      policyName: "test.poll",
      reason: "disposed",
    });
    expect(ticks).toEqual([0]);
  });
});

describe("poke and stop", () => {
  test("poke ticks now while waiting, and once more after a running tick however often it is poked", async () => {
    const clock = timerClock();
    const ticks: number[] = [];
    const running = deferred<undefined>();
    const loop = createCadencePolicy({
      clock,
      intervalMs: 1000,
      name: "test.poke",
    }).start(() => {
      ticks.push(clock.now());
      return ticks.length === 2 ? running.promise : Promise.resolve();
    });
    live.push(loop);
    await flushMicrotasks();
    clock.advance(400);
    loop.poke();
    expect(ticks).toEqual([0, 400]);
    loop.poke();
    loop.poke();
    expect(ticks).toEqual([0, 400]);
    clock.advance(100);
    running.resolve(undefined);
    await flushMicrotasks();
    expect(ticks).toEqual([0, 400, 500]);
    clock.advance(999);
    expect(ticks).toEqual([0, 400, 500]);
    clock.advance(1);
    expect(ticks).toEqual([0, 400, 500, 1500]);
  });

  test("dispose stops the cadence as disposed, without a report, and lets go of the activity source", async () => {
    const reports: unknown[] = [];
    const activity = manualActivity("focused");
    const run = await cadence({
      activity,
      intervalMs: 1000,
      name: "test.dispose",
      report: (report) => reports.push(report),
    });
    expect(activity.listeners()).toBe(1);
    run.loop.dispose();
    run.loop.poke();
    await run.advance(5000);
    expect(run.ticks).toEqual([0]);
    expect(activity.listeners()).toBe(0);
    expect(await run.loop.stopped).toEqual({
      policyName: "test.dispose",
      reason: "disposed",
    });
    expect(reports).toEqual([]);
  });

  test("aborting the start signal disposes the cadence; an aborted signal never ticks", async () => {
    const controller = new AbortController();
    const run = await cadence({ intervalMs: 1000 }, controller.signal);
    controller.abort();
    await run.advance(5000);
    expect(run.ticks).toEqual([0]);
    const stopped = await run.loop.stopped;
    expect(stopped.reason).toBe("disposed");

    const aborted = await cadence({ intervalMs: 1000 }, AbortSignal.abort());
    expect(aborted.ticks).toEqual([]);
    const abortedStop = await aborted.loop.stopped;
    expect(abortedStop.reason).toBe("disposed");
  });
});

describe("document activity", () => {
  test("read reports hidden over unfocused over focused, from the document's visibility and focus", () => {
    const stage = stageOf();
    const activity = createDocumentActivity();
    expect(activity.read()).toBe("focused");
    stage.blur();
    expect(activity.read()).toBe("unfocused");
    stage.hide();
    expect(activity.read()).toBe("hidden");
    stage.show();
    expect(activity.read()).toBe("unfocused");
    stage.focus();
    expect(activity.read()).toBe("focused");
  });

  test("subscribers hear each change once, until they dispose", () => {
    const stage = stageOf();
    const activity = createDocumentActivity();
    const heard: Activity[] = [];
    const subscription = activity.subscribe((next) => heard.push(next));
    stage.blur();
    stage.blur();
    stage.hide();
    stage.show();
    stage.focus();
    expect(heard).toEqual(["unfocused", "hidden", "unfocused", "focused"]);
    subscription.dispose();
    stage.blur();
    expect(heard).toHaveLength(4);
  });
});

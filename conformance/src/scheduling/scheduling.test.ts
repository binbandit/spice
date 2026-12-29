// Scheduling: named boundary policies, the real clock, deadlines, retries, debounce/idle/ttl timers, serial lanes
// and abort helpers.

import { describe, expect, test } from "bun:test";

import { deferred, flushMicrotasks, sleep } from "@/support/async";
import { timerClock } from "@/support/clock";
import { impl } from "@/support/harness";
import { scheduling } from "@/support/scheduling";

const {
  DeadlineExceededError,
  RetryExhaustedError,
  createDeadlinePolicy,
  createDebouncePolicy,
  createIdlePolicy,
  createRetryPolicy,
  createSerialPolicy,
  createTaskBoundaryPolicy,
  createTtlPolicy,
  onAbort,
  raceAbort,
  realClock,
} = scheduling;

const nameError = (create: () => unknown) => {
  expect(create).toThrow(TypeError);
  expect(create).toThrow(
    'name must be lowercase segments joined by "-" or "."'
  );
};

describe("task boundary policies", () => {
  test("the store runtime's boundary names are valid policy names; others are refused", () => {
    for (const name of [
      "store.notify",
      "store.unobserved",
      "store.member-unobserved",
    ]) {
      expect(
        createTaskBoundaryPolicy({ boundary: "microtask", name }).name
      ).toBe(name);
    }
    for (const name of [
      "Store.notify",
      "store..notify",
      "store notify",
      ".store",
      "store-",
    ]) {
      nameError(() =>
        createTaskBoundaryPolicy({ boundary: "microtask", name })
      );
    }
  });

  test("a microtask boundary runs before the next task; a task boundary runs on the clock", async () => {
    const clock = timerClock();
    const log: string[] = [];
    createTaskBoundaryPolicy({
      boundary: "task",
      clock,
      name: "test.task",
    }).arm(() => log.push("task"));
    createTaskBoundaryPolicy({ boundary: "microtask", name: "test.micro" }).arm(
      () => log.push("microtask")
    );
    expect(log).toEqual([]);
    await Promise.resolve();
    expect(log).toEqual(["microtask"]);
    expect(clock.delays).toEqual([0]);
    clock.advance(0);
    expect(log).toEqual(["microtask", "task"]);
  });

  test("a task boundary keeps the process alive until it runs or is disposed", async () => {
    const clock = timerClock();
    const policy = createTaskBoundaryPolicy({
      boundary: "task",
      clock,
      name: "test.task",
    });
    policy.arm(() => null).dispose();
    expect(clock.pending()).toBe(0);
    const settled = policy.settled();
    expect(clock.keepsAlive).toEqual([true, true]);
    clock.advance(0);
    await settled;
    expect(clock.pending()).toBe(0);
  });

  test("disposing an armed boundary cancels it, and settled() resolves at the boundary", async () => {
    const policy = createTaskBoundaryPolicy({
      boundary: "microtask",
      name: "test.micro",
    });
    const log: string[] = [];
    policy.arm(() => log.push("cancelled")).dispose();
    policy.arm(() => log.push("ran"));
    await policy.settled();
    expect(log).toEqual(["ran"]);
  });

  test("a store's transition publish lands on its microtask boundary, before a task boundary", async () => {
    const store = impl.core.createStore(0, { name: "boundary.store" });
    const log: string[] = [];
    store.subscribeCommits((commit) => log.push(commit.kind));
    store.set(1, { commit: "transition" });
    await createTaskBoundaryPolicy({
      boundary: "microtask",
      name: "test.after",
    }).settled();
    expect(log).toEqual(["transition"]);
  });
});

describe("realClock", () => {
  test("schedule runs after the delay unless disposed, and refuses negative or non-finite delays", async () => {
    const log: string[] = [];
    realClock.schedule(0, () => log.push("ran"));
    realClock.schedule(0, () => log.push("cancelled")).dispose();
    await sleep(5);
    expect(log).toEqual(["ran"]);
    expect(() => realClock.schedule(-1, () => null)).toThrow(
      "delayMs must be a finite non-negative number"
    );
    expect(() =>
      realClock.schedule(Number.POSITIVE_INFINITY, () => null)
    ).toThrow(RangeError);
  });

  test("now is wall time and monotonicNow is performance time", () => {
    expect(Math.abs(realClock.now() - Date.now())).toBeLessThan(50);
    expect(Math.abs(realClock.monotonicNow() - performance.now())).toBeLessThan(
      50
    );
  });
});

describe("deadline policy", () => {
  test("a run that finishes in time resolves with its value", async () => {
    const policy = createDeadlinePolicy({
      clock: timerClock(),
      name: "test.deadline",
      timeoutMs: 100,
    });
    await expect(policy.run(() => Promise.resolve("done"))).resolves.toBe(
      "done"
    );
  });

  test("a run past the deadline rejects with DeadlineExceededError and aborts the work's signal", async () => {
    const clock = timerClock();
    const policy = createDeadlinePolicy({
      clock,
      name: "test.deadline",
      timeoutMs: 100,
    });
    const signals: AbortSignal[] = [];
    const running = policy.run((signal) => {
      signals.push(signal);
      return deferred<string>().promise;
    });
    clock.advance(100);
    try {
      await running;
      throw new Error("expected the deadline to pass");
    } catch (error) {
      expect(error).toBeInstanceOf(DeadlineExceededError);
      expect(error).toMatchObject({
        code: "deadline_exceeded",
        message: "Deadline exceeded for test.deadline",
        name: "DeadlineExceededError",
        policyName: "test.deadline",
      });
    }
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[0]?.reason).toBeInstanceOf(DeadlineExceededError);
  });

  test("an outer abort rejects with its reason; an already aborted signal never starts the work", async () => {
    const policy = createDeadlinePolicy({
      clock: timerClock(),
      name: "test.deadline",
      timeoutMs: 100,
    });
    const controller = new AbortController();
    const running = policy.run(
      () => deferred<string>().promise,
      controller.signal
    );
    const reason = new Error("stop");
    controller.abort(reason);
    await expect(running).rejects.toBe(reason);
    let started = false;
    await expect(
      policy.run(() => {
        started = true;
        return Promise.resolve(1);
      }, controller.signal)
    ).rejects.toBe(reason);
    expect(started).toBe(false);
  });

  test.each([
    [{}, true],
    [{ keepEventLoopAlive: true }, true],
    [{ keepEventLoopAlive: false }, false],
  ] as const)(
    "a run under %o keeps the process alive: %p, and never past its end",
    async (extra, keepsAlive) => {
      const clock = timerClock();
      const policy = createDeadlinePolicy({
        ...extra,
        clock,
        name: "test.deadline",
        timeoutMs: 100,
      });
      await policy.run(() => Promise.resolve("early"));
      expect(clock.pending()).toBe(0);
      const controller = new AbortController();
      const running = policy.run(
        () => deferred<string>().promise,
        controller.signal
      );
      expect(clock.pending()).toBe(1);
      const reason = new Error("stop");
      controller.abort(reason);
      await expect(running).rejects.toBe(reason);
      expect(clock.pending()).toBe(0);
      expect(clock.keepsAlive).toEqual([keepsAlive, keepsAlive]);
    }
  );

  test("timeoutMs must be a finite non-negative number", () => {
    expect(() =>
      createDeadlinePolicy({ name: "test.deadline", timeoutMs: -1 })
    ).toThrow("timeoutMs must be a finite non-negative number");
  });
});

describe("retry policy", () => {
  const options = {
    initialDelayMs: 100,
    maxDelayMs: 1000,
    name: "test.retry",
  } as const;

  test("delays grow by the backoff factor and cap at maxDelayMs", () => {
    const policy = createRetryPolicy({
      ...options,
      backoffFactor: 3,
      maxAttempts: 10,
    });
    expect([1, 2, 3, 4].map((attempt) => policy.delayMsFor(attempt))).toEqual([
      100, 300, 900, 1000,
    ]);
  });

  test("jitter spreads the delay below the computed one using random()", () => {
    const low = createRetryPolicy({
      ...options,
      jitter: "full",
      maxAttempts: 3,
      random: () => 0,
    });
    const high = createRetryPolicy({
      ...options,
      jitter: "equal",
      maxAttempts: 3,
      random: () => 1,
    });
    const half = createRetryPolicy({
      ...options,
      jitter: "equal",
      maxAttempts: 3,
      random: () => 0,
    });
    expect([low.delayMsFor(2), high.delayMsFor(2), half.delayMsFor(2)]).toEqual(
      [0, 200, 100]
    );
  });

  test("a delay hint replaces the delay or raises it to a minimum, within maxDelayMs", () => {
    const policy = createRetryPolicy({ ...options, maxAttempts: 3 });
    expect(policy.delayMsFor(1, { delayMs: 500, kind: "replace" })).toBe(500);
    expect(policy.delayMsFor(1, { delayMs: 5000, kind: "replace" })).toBe(1000);
    expect(policy.delayMsFor(2, { delayMs: 50, kind: "minimum" })).toBe(200);
    expect(policy.delayMsFor(2, { delayMs: 400, kind: "minimum" })).toBe(400);
  });

  test("runWithRetry retries failures after each delay and resolves with the first success", async () => {
    const clock = timerClock();
    const policy = createRetryPolicy({ ...options, clock, maxAttempts: 3 });
    const attempts: number[] = [];
    const running = policy.runWithRetry((attempt) => {
      attempts.push(attempt);
      return attempt < 3
        ? Promise.reject(new Error(`fail ${attempt}`))
        : Promise.resolve("third time");
    });
    await flushMicrotasks();
    clock.advance(100);
    await flushMicrotasks();
    clock.advance(200);
    await expect(running).resolves.toBe("third time");
    expect(attempts).toEqual([1, 2, 3]);
    expect(clock.delays).toEqual([100, 200]);
  });

  test("exhausting maxAttempts rejects with RetryExhaustedError carrying the last error as cause", async () => {
    const clock = timerClock();
    const policy = createRetryPolicy({ ...options, clock, maxAttempts: 2 });
    const last = new Error("fail 2");
    const running = policy.runWithRetry((attempt) =>
      Promise.reject(attempt === 2 ? last : new Error("fail 1"))
    );
    await flushMicrotasks();
    clock.advance(100);
    try {
      await running;
      throw new Error("expected exhaustion");
    } catch (error) {
      expect(error).toBeInstanceOf(RetryExhaustedError);
      expect(error).toMatchObject({
        attempts: 2,
        cause: last,
        code: "retry_exhausted",
        message: "Retry exhausted for test.retry after 2 attempts",
        name: "RetryExhaustedError",
        policyName: "test.retry",
      });
    }
  });

  test("shouldRetry false rethrows the error at once", async () => {
    const policy = createRetryPolicy({
      ...options,
      maxAttempts: 5,
      shouldRetry: () => false,
    });
    const fatal = new Error("fatal");
    await expect(policy.runWithRetry(() => Promise.reject(fatal))).rejects.toBe(
      fatal
    );
  });

  test("an until-signal policy needs a signal, and aborting it ends the retries", async () => {
    const clock = timerClock();
    const policy = createRetryPolicy({
      ...options,
      clock,
      mode: "until-signal",
    });
    await expect(policy.runWithRetry(() => Promise.resolve(1))).rejects.toThrow(
      "test.retry: runWithRetry needs the signal that ends an until-signal policy"
    );
    const controller = new AbortController();
    const running = policy.runWithRetry(
      () => Promise.reject(new Error("again")),
      controller.signal
    );
    await flushMicrotasks();
    const reason = new Error("enough");
    controller.abort(reason);
    await expect(running).rejects.toBe(reason);
  });

  test.each([{ maxAttempts: 3 }, { mode: "until-signal" }] as const)(
    "runWithRetry keeps the process alive between attempts unless the policy opts out (%o)",
    async (ending) => {
      const waitOf = async (policy: {
        readonly keepEventLoopAlive?: boolean;
      }) => {
        const clock = timerClock();
        const controller = new AbortController();
        const running = createRetryPolicy({
          ...options,
          ...ending,
          ...policy,
          clock,
        }).runWithRetry(
          () => Promise.reject(new Error("again")),
          controller.signal
        );
        await flushMicrotasks();
        const waiting = clock.pending();
        const reason = new Error("enough");
        controller.abort(reason);
        const released = clock.pending() === 0;
        await expect(running).rejects.toBe(reason);
        return { keepsAlive: clock.keepsAlive, released, waiting };
      };
      const held = { keepsAlive: [true], released: true, waiting: 1 };
      expect(await waitOf({})).toEqual(held);
      expect(await waitOf({ keepEventLoopAlive: true })).toEqual(held);
      expect(await waitOf({ keepEventLoopAlive: false })).toEqual({
        ...held,
        keepsAlive: [false],
      });
    }
  );

  test("options are validated", () => {
    expect(() => createRetryPolicy({ ...options, maxAttempts: 0 })).toThrow(
      "maxAttempts must be a positive integer below Number.MAX_SAFE_INTEGER"
    );
    expect(() =>
      createRetryPolicy({ ...options, maxAttempts: 2, maxDelayMs: 10 })
    ).toThrow("test.retry: maxDelayMs must be at least initialDelayMs");
    expect(() =>
      createRetryPolicy({ ...options, backoffFactor: 0.5, maxAttempts: 2 })
    ).toThrow("test.retry: backoffFactor must be a finite number at least 1");
  });

  test("schedule waits the attempt's delay; disposing it rejects with an AbortError", async () => {
    const clock = timerClock();
    const policy = createRetryPolicy({ ...options, clock, maxAttempts: 3 });
    const wait = policy.schedule(2);
    expect(wait.delayMs).toBe(200);
    clock.advance(200);
    await expect(wait.elapsed).resolves.toBeUndefined();
    const cancelled = policy.schedule(1);
    cancelled.dispose();
    await expect(cancelled.elapsed).rejects.toMatchObject({
      message: "Operation aborted for test.retry",
      name: "AbortError",
    });
    // Like any clock timer, a wait on its own never keeps the process alive.
    expect(clock.keepsAlive).toEqual([false, false]);
  });
});

describe("timer policies", () => {
  test("debounce runs the latest call once the calls stop for delayMs", () => {
    const clock = timerClock();
    const calls: string[] = [];
    const debounced = createDebouncePolicy({
      clock,
      delayMs: 50,
      name: "test.debounce",
    }).wrap((value: string) => calls.push(value));
    debounced("a");
    clock.advance(40);
    debounced("b");
    clock.advance(40);
    expect(calls).toEqual([]);
    clock.advance(10);
    expect(calls).toEqual(["b"]);
    debounced("c");
    debounced.dispose();
    debounced("d");
    clock.advance(100);
    expect(calls).toEqual(["b"]);
  });

  test("an idle timer fires after idleMs without a kick; each kick restarts it", () => {
    const clock = timerClock();
    let fired = 0;
    const idle = createIdlePolicy({
      clock,
      idleMs: 100,
      name: "test.idle",
    }).arm(() => {
      fired += 1;
    });
    clock.advance(90);
    idle.kick();
    clock.advance(90);
    expect(fired).toBe(0);
    clock.advance(10);
    expect(fired).toBe(1);
    idle.dispose();
    idle.kick();
    clock.advance(500);
    expect(fired).toBe(1);
  });

  test("a ttl timer per key: re-arming a key replaces its timer, and a stale dispose leaves the new one", () => {
    const clock = timerClock();
    const expired: string[] = [];
    const ttl = createTtlPolicy({ clock, name: "test.ttl", ttlMs: 100 });
    const first = ttl.arm("a", () => expired.push("a1"));
    clock.advance(50);
    ttl.arm("a", () => expired.push("a2"));
    ttl.arm("b", () => expired.push("b"));
    first.dispose();
    clock.advance(60);
    expect(expired).toEqual([]);
    clock.advance(40);
    expect(expired).toEqual(["a2", "b"]);
  });
});

describe("serial policy", () => {
  test("unkeyed runs execute one at a time in call order", async () => {
    const serial = createSerialPolicy({ name: "test.serial" });
    const log: string[] = [];
    const gate = deferred<undefined>();
    const first = serial.run(async () => {
      log.push("first:start");
      await gate.promise;
      log.push("first:end");
      return 1;
    });
    const second = serial.run(() => {
      log.push("second");
      return 2;
    });
    await flushMicrotasks();
    expect(log).toEqual(["first:start"]);
    gate.resolve(undefined);
    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
    expect(log).toEqual(["first:start", "first:end", "second"]);
  });

  test("keyed lanes run independently, and a failure does not block its lane", async () => {
    const serial = createSerialPolicy({ name: "test.serial" });
    const log: string[] = [];
    const gate = deferred<undefined>();
    const blocked = serial.runKeyed("a", async () => {
      await gate.promise;
      log.push("a1");
    });
    const other = serial.runKeyed("b", () => {
      log.push("b1");
    });
    await other;
    expect(log).toEqual(["b1"]);
    const failing = serial.runKeyed("b", () =>
      Promise.reject(new Error("b2 failed"))
    );
    const after = serial.runKeyed("b", () => {
      log.push("b3");
    });
    await expect(failing).rejects.toThrow("b2 failed");
    await after;
    gate.resolve(undefined);
    await blocked;
    await serial.settled();
    expect(log).toEqual(["b1", "b3", "a1"]);
  });

  test("the policy name is validated", () => {
    nameError(() => createSerialPolicy({ name: "Bad Name" }));
  });
});

describe("abort helpers", () => {
  test("onAbort calls the listener on abort (or at once when already aborted) and can be removed", () => {
    const reasons: unknown[] = [];
    const controller = new AbortController();
    const removed = onAbort(controller.signal, (reason) =>
      reasons.push(`removed:${String(reason)}`)
    );
    onAbort(controller.signal, (reason) => reasons.push(reason));
    removed.dispose();
    controller.abort("stop");
    onAbort(controller.signal, (reason) =>
      reasons.push(`late:${String(reason)}`)
    );
    onAbort(undefined, () => reasons.push("never")).dispose();
    expect(reasons).toEqual(["stop", "late:stop"]);
  });

  test("raceAbort settles with the work, or with the abort reason (mapped when asked)", async () => {
    await expect(raceAbort(Promise.resolve(1))).resolves.toBe(1);
    const controller = new AbortController();
    const pending = raceAbort(deferred<number>().promise, controller.signal);
    const mapped = raceAbort(
      deferred<number>().promise,
      controller.signal,
      () => -1
    );
    controller.abort("gone");
    await expect(pending).rejects.toBe("gone");
    await expect(mapped).resolves.toBe(-1);
    let started = false;
    await expect(
      raceAbort(() => {
        started = true;
        return 1;
      }, controller.signal)
    ).rejects.toBe("gone");
    expect(started).toBe(false);
  });
});

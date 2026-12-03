# @orni/scheduling

Named timing policies behind one clock seam: where deferred work runs, how long work may take, how failures are retried, and how timers coalesce. Every policy takes an optional `clock`, so tests drive time by hand. No React, no DOM; `@orni/core` builds its store boundaries (`store.notify`, `store.unobserved`, `store.member-unobserved`) on it.

Policy names are lowercase segments joined by `-` or `.` and identify the policy in traces and errors.

## API

| Export | What it does |
| --- | --- |
| `realClock` | `now()` (wall), `monotonicNow()` (performance), `schedule(delayMs, run, { keepEventLoopAlive? })`: validated, segmented past setTimeout's limit, not keeping a process alive unless asked. |
| `createTaskBoundaryPolicy({ name, boundary: "microtask" \| "task", clock? })` | `arm(fn)` runs `fn` at the boundary (disposable); `settled()` resolves there. |
| `createDeadlinePolicy({ name, timeoutMs, clock? })` | `run(work(signal), signal?)` rejects with `DeadlineExceededError` (aborting `work`'s signal) or the caller's abort reason. |
| `createRetryPolicy({ name, maxAttempts \| mode: "until-signal", initialDelayMs, maxDelayMs, backoffFactor?, jitter?, random?, shouldRetry?, delayHintFrom?, clock? })` | `delayMsFor(attempt, hint?)`, `schedule(attempt, signal?, hint?)`, `runWithRetry(run(attempt, signal), signal?)`; `RetryExhaustedError` carries the last error as `cause`. |
| `createDebouncePolicy({ name, delayMs })`, `createIdlePolicy({ name, idleMs })`, `createTtlPolicy({ name, ttlMs })` | `wrap(fn)` (latest call after a quiet period), `arm(fn)` with `kick()`, `arm(key, fn)` per key. |
| `createSerialPolicy({ name })` | `run(work)` one at a time, `runKeyed(key, work)` per lane, `settled(key?)`; a failure never blocks its lane. |
| `onAbort(signal, listener)`, `raceAbort(work, signal?, onAborted?)`, `abortError(name)` | Abort plumbing the policies share. |

## Example

```ts
import { createDeadlinePolicy, createRetryPolicy } from "@orni/scheduling";

const retry = createRetryPolicy({
  name: "sync.pull",
  maxAttempts: 5,
  initialDelayMs: 250,
  maxDelayMs: 10_000,
  jitter: "equal",
  shouldRetry: (error) => !(error instanceof TypeError),
});
const deadline = createDeadlinePolicy({
  name: "sync.pull-attempt",
  timeoutMs: 5000,
});

export const pull = (signal: AbortSignal) =>
  retry.runWithRetry(
    () =>
      deadline.run(
        (attemptSignal) => fetch("/pull", { signal: attemptSignal }),
        signal
      ),
    signal
  );
```

## Notes

- Only `createTaskBoundaryPolicy` and `realClock` are original names; the original ships the other policies minified, so their names are ours (the behavior is proven against the original by the conformance suite).
- The original also has frame (requestAnimationFrame, parked while hidden) and interval policies; they wait for a consumer.

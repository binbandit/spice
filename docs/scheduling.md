# Scheduling

`@orni/scheduling` names every timing decision: where deferred work runs, how long work may take, how failures retry, and how timers coalesce. Every policy takes an optional `clock`, so tests drive time by hand. Policy names are lowercase segments joined by `-` or `.` (`sync.pull`) and show up in traces and errors.

| Policy | What it does |
| --- | --- |
| `createTaskBoundaryPolicy({ name, boundary: "microtask" \| "task" })` | `arm(fn)` runs at the boundary; `settled()` resolves there. Orni's own store boundaries are built on it. |
| `createDeadlinePolicy({ name, timeoutMs })` | `run(work(signal), signal?)` rejects with `DeadlineExceededError` and aborts `work`'s signal. |
| `createRetryPolicy({ name, maxAttempts \| mode: "until-signal", initialDelayMs, maxDelayMs, backoffFactor?, jitter?, shouldRetry? })` | `runWithRetry(run(attempt, signal), signal?)`; `RetryExhaustedError` carries the last error as `cause`. |
| `createDebouncePolicy({ name, delayMs })` | `wrap(fn)` runs the latest call after a quiet period. |
| `createIdlePolicy({ name, idleMs })` | `arm(fn)` with `kick()` to postpone. |
| `createTtlPolicy({ name, ttlMs })` | `arm(key, fn)` per key: expiry timers. |
| `createSerialPolicy({ name })` | `run(work)` one at a time, `runKeyed(key, work)` per lane; a failure never blocks its lane. |
| `realClock` | `now()`, `monotonicNow()`, `schedule(delayMs, run)`. |

```ts
import { createDeadlinePolicy, createRetryPolicy } from "@orni/scheduling";

const retry = createRetryPolicy({
  name: "sync.pull",
  maxAttempts: 5,
  initialDelayMs: 250,
  maxDelayMs: 10_000,
  jitter: "equal",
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

Typical uses in an app: a debounce policy for saving a text field, a TTL policy as a family's `keep` (collect a member after it has been unheld for a while), a serial policy so writes to one record never overlap, and retry plus deadline inside a resource's `read`.

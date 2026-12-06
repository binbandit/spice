# Scheduling

`@usespice/scheduling` names every timing decision: where deferred work runs, how long work may take, how failures retry, and how timers coalesce. Every policy takes an optional `clock`, so tests drive time by hand. Policy names are lowercase segments joined by `-` or `.` (`sync.pull`) and show up in traces and errors.

| Policy | What it does |
| --- | --- |
| `createTaskBoundaryPolicy({ name, boundary: "microtask" \| "task" })` | `arm(fn)` runs at the boundary; `settled()` resolves there. Spice's own store boundaries are built on it. |
| `createDeadlinePolicy({ name, timeoutMs })` | `run(work(signal), signal?)` rejects with `DeadlineExceededError` and aborts `work`'s signal. |
| `createRetryPolicy({ name, maxAttempts \| mode: "until-signal", initialDelayMs, maxDelayMs, backoffFactor?, jitter?, shouldRetry? })` | `runWithRetry(run(attempt, signal), signal?)`; `RetryExhaustedError` carries the last error as `cause`. |
| `createDebouncePolicy({ name, delayMs })` | `wrap(fn)` runs the latest call after a quiet period. |
| `createIdlePolicy({ name, idleMs })` | `arm(fn)` with `kick()` to postpone. |
| `createTtlPolicy({ name, ttlMs })` | `arm(key, fn)` per key: expiry timers. |
| `createSerialPolicy({ name })` | `run(work)` one at a time, `runKeyed(key, work)` per lane; a failure never blocks its lane. |
| `createCadencePolicy({ name, intervalMs, unfocusedIntervalMs?, hiddenIntervalMs?, activity?, retry?, jitter?, leading? })` | `start(tick, signal?)` polls: it ticks, waits one interval for the current activity after the tick settles, and ticks again. `poke()` ticks now; a failed tick retries through `retry` or stops the loop. |
| `createFramePolicy({ name, park? })` | `arm(run)` runs `run({ timestampMs, elapsedMs, frame })` every animation frame until it returns `"done"`; it parks while the document is hidden (or the window blurred), and a run over 50 ms is measured as `spice.slow-frame:<name>`. |
| `createDocumentActivity()` | The activity a cadence follows: `read()` gives `focused`, `unfocused` or `hidden`; `subscribe(listener)` hears each change. |
| `realClock` | `now()`, `monotonicNow()`, `schedule(delayMs, run)`. |

```ts
import { createDeadlinePolicy, createRetryPolicy } from "@usespice/scheduling";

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

Polling while something is shown, slower when the window is in the background and paused while it is hidden:

```ts
import { createResourceStore } from "@usespice/core";
import {
  createCadencePolicy,
  createDocumentActivity,
} from "@usespice/scheduling";

const poll = createCadencePolicy({
  name: "inbox.poll",
  intervalMs: 5000,
  unfocusedIntervalMs: 30_000,
  hiddenIntervalMs: null,
  activity: createDocumentActivity(),
  jitter: "equal",
});

export const inbox = createResourceStore({
  name: "inbox",
  read: async (): Promise<unknown> => (await fetch("/inbox")).json(),
  // While anything shows the inbox, re-read it on the cadence; the cleanup stops the loop.
  onObserved: () =>
    poll.start(async () => {
      await inbox.refresh();
    }).dispose,
});
```

A failed tick stops the cadence and reports through `report` (by default one `console.warn` naming the policy, the reason and the error's class, never its message). Pass a `retry` policy to keep polling through failures. Cadences and frame loops never report a `dispose` or `cancel`.

Typical uses in an app: a debounce policy for saving a text field, a TTL policy as a family's `keep` (collect a member after it has been unheld for a while), a serial policy so writes to one record never overlap, retry plus deadline inside a resource's `read`, a cadence to poll, and a frame policy for an animation driven from a store.

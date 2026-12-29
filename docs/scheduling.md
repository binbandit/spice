# Scheduling

`@usespice/scheduling` names every timing decision: where deferred work runs, how long work may take, how failures retry, and how timers coalesce. Every policy takes an optional `clock`, so tests drive time by hand. Policy names are lowercase segments joined by `-` or `.` (`sync.pull`) and show up in traces and errors.

| Policy | What it does |
| --- | --- |
| `createTaskBoundaryPolicy({ name, boundary: "microtask" \| "task" })` | `arm(fn)` runs at the boundary; `settled()` resolves there. Spice's own store boundaries are built on it. |
| `createDeadlinePolicy({ name, timeoutMs, keepEventLoopAlive? })` | `run(work(signal), signal?)` rejects with `DeadlineExceededError` and aborts `work`'s signal. |
| `createRetryPolicy({ name, maxAttempts \| mode: "until-signal", initialDelayMs, maxDelayMs, backoffFactor?, jitter?, shouldRetry?, keepEventLoopAlive? })` | `runWithRetry(run(attempt, signal), signal?)`; `RetryExhaustedError` carries the last error as `cause`. |
| `createDebouncePolicy({ name, delayMs })` | `wrap(fn)` runs the latest call after a quiet period. |
| `createIdlePolicy({ name, idleMs })` | `arm(fn)` with `kick()` to postpone. |
| `createTtlPolicy({ name, ttlMs })` | `arm(key, fn)` per key: expiry timers. |
| `createSerialPolicy({ name })` | `run(work)` one at a time, `runKeyed(key, work)` per lane; a failure never blocks its lane. |
| `createCadencePolicy({ name, intervalMs, unfocusedIntervalMs?, hiddenIntervalMs?, activity?, retry?, jitter?, leading? })` | `start(tick, signal?)` polls one interval after each successful tick. `poke()` requests a tick. A failed tick retries through `retry` or stops the loop. |
| `createFramePolicy({ name, park?, report?, clock? })` | `arm(run)` passes `{ timestampMs, elapsedMs, frame }` on each animation frame. Loops park while hidden and, by default, while blurred. |
| `createVideoFramePolicy({ name, report?, clock? })` | `arm(video, run)` passes `{ mediaTime, presentedFrames }` on each video frame. |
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

In a script or CLI, `runWithRetry` keeps the process alive while it waits between attempts, and a deadline's `run` keeps it alive until the work settles or the deadline passes. Aborting the signal a run was given releases the process at once, so give the deadline the same signal as the retry, as `pull` does. For background work that must not hold a process open, such as a reconnect loop, pass `keepEventLoopAlive: false` to both policies.

Work armed on a task boundary also holds the process until it runs. A retry policy's `schedule()` on its own never does, and neither do the debounce, idle, TTL and cadence policies, a cadence's backoff included.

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

A failed tick stops the cadence and calls `report` by default. Pass a `retry` policy to keep polling through failures. With `hiddenIntervalMs: null`, a failure while hidden leaves one retry due without starting a timer. Hiding during backoff cancels the timer. In either case the pending retry runs once as soon as the document becomes visible.

Calling `poke()` during an interval, backoff or pause starts a tick immediately. Pokes during a running tick coalesce into one follow-up tick if it succeeds. If it fails, the usual backoff applies.

## Animation and video frames

Use `createFramePolicy` for animation. All loops armed on one policy share a single document activity subscription, released when the last loop stops. Elapsed time starts at the first frame and excludes parked time. Set `park: "hidden"` to keep drawing while the window is blurred.

Use `createVideoFramePolicy` to follow the video source's own frame delivery. For example, this callback synchronizes a playback counter with each presented frame.

```ts
import { createVideoFramePolicy } from "@usespice/scheduling";

const counter = createVideoFramePolicy({ name: "player.counter" });

export const followPlayback = (
  video: HTMLVideoElement,
  output: HTMLOutputElement
) =>
  counter.arm(video, ({ mediaTime, presentedFrames }) => {
    output.value = `${mediaTime.toFixed(2)} s (frame ${presentedFrames})`;
  });
```

The policy requests one callback at a time. `VideoFrameInfo` contains the media time in seconds and the source's presented frame count. The `VideoFrameSource` must provide `requestVideoFrameCallback` or `arm` throws a `TypeError`. Cancellation calls `cancelVideoFrameCallback` if available. The loop ignores late deliveries.

Both policies run callbacks synchronously. Returning `"done"` resolves `loop.stopped` with `{ policyName, reason: "done" }`. Calling `cancel()` or `dispose()` resolves it with reason `"cancelled"`. A throw resolves it with reason `"run-failed"` and the original `cause`. A video loop has type `VideoFrameLoop` and its stop result has type `VideoFrameStopped`.

Frame and cadence failures that stop a loop call `report`. The default warning names the policy, reason and error class and omits the message. User cancellation is silent. When the performance timeline is available, a frame callback lasting over 50 ms records `spice.slow-frame:<name>` at most once per minute across all loops of the same policy. A failed measurement leaves the loop running.

Typical uses in an app: a debounce policy for saving a text field, a TTL policy as a family's `keep` (collect a member after it has been unheld for a while), a serial policy so writes to one record never overlap, retry plus deadline inside a resource's `read`, a cadence to poll, and a frame policy for an animation driven from a store.

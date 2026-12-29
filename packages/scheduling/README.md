# @usespice/scheduling

Named timing policies govern where deferred work runs, how long work may take, how failures are retried, how timers coalesce, how often to poll and when to draw. An optional `clock` lets tests drive time by hand. Frame policies and document activity use browser APIs only when needed. `@usespice/core` builds its store boundaries (`store.notify`, `store.unobserved`, `store.member-unobserved`) on this package.

Policy names are lowercase segments joined by `-` or `.` and identify the policy in traces and errors.

## API

| Export | What it does |
| --- | --- |
| `realClock` | `now()` (wall), `monotonicNow()` (performance), `schedule(delayMs, run, { keepEventLoopAlive? })`: validated, segmented past setTimeout's limit, not keeping a process alive unless asked. |
| `createTaskBoundaryPolicy({ name, boundary: "microtask" \| "task", clock? })` | `arm(fn)` runs `fn` at the boundary (disposable); `settled()` resolves there. |
| `createDeadlinePolicy({ name, timeoutMs, keepEventLoopAlive?, clock? })` | `run(work(signal), signal?)` rejects with `DeadlineExceededError` (aborting `work`'s signal) or the caller's abort reason. |
| `createRetryPolicy({ name, maxAttempts \| mode: "until-signal", initialDelayMs, maxDelayMs, backoffFactor?, jitter?, random?, shouldRetry?, delayHintFrom?, keepEventLoopAlive?, clock? })` | `delayMsFor(attempt, hint?)`, `schedule(attempt, signal?, hint?)`, `runWithRetry(run(attempt, signal), signal?)`; `RetryExhaustedError` carries the last error as `cause`. |
| `createDebouncePolicy({ name, delayMs })`, `createIdlePolicy({ name, idleMs })`, `createTtlPolicy({ name, ttlMs })` | `wrap(fn)` (latest call after a quiet period), `arm(fn)` with `kick()`, `arm(key, fn)` per key. |
| `createSerialPolicy({ name })` | `run(work)` one at a time, `runKeyed(key, work)` per lane, `settled(key?)`; a failure never blocks its lane. |
| `createCadencePolicy({ name, intervalMs, unfocusedIntervalMs?, hiddenIntervalMs?, activity?, retry?, jitter?, random?, leading?, report?, clock? })` | `start(tick, signal?)` gives `{ poke, dispose, stopped }`. A leading tick is followed by one interval after each successful tick, with jitter drawn once per wait. Activity changes re-time the wait from the same start. Without `activity` the cadence counts as focused. |
| `createFramePolicy({ name, park?: "hidden" \| "hidden-or-blurred", report?, clock? })` | `arm(run)` calls `run({ timestampMs, elapsedMs, frame })` on each animation frame. Elapsed time excludes time parked while hidden or, by default, blurred. Armed loops on one policy share a single document activity subscription until the last stops. Arming without `requestAnimationFrame` throws a `TypeError`. |
| `createVideoFramePolicy({ name, report?, clock? })` | `arm(video, run)` requests one video callback at a time. It passes `{ mediaTime, presentedFrames }` to `run`. A source without `requestVideoFrameCallback` throws a `TypeError` at arm time. |
| `createDocumentActivity()` | An `ActivitySource`: `read()` gives `hidden` (document hidden), `unfocused` (window blurred) or `focused`; `subscribe(listener)` hears each change once. |
| `onAbort(signal, listener)`, `raceAbort(work, signal?, onAborted?)`, `abortError(name)` | Abort plumbing the policies share. |

## Example

```ts
import { createDeadlinePolicy, createRetryPolicy } from "@usespice/scheduling";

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

- `runWithRetry` keeps a Node or Bun process alive while it waits between attempts, and a deadline's `run` keeps it alive until the work settles or the deadline passes. Pass `keepEventLoopAlive: false` to each policy behind background work that must not hold a process open. Aborting the signal a run was given releases the process at once, so give a deadline inside a retry the same signal.
- Work armed on a task boundary holds the process until it runs. A retry policy's `schedule()` on its own never does, and neither do the debounce, idle, TTL and cadence policies, a cadence's backoff through `retry` included.
- With `retry`, a failed cadence tick waits for `retry.schedule(failures)`. With `hiddenIntervalMs: null`, hiding cancels backoff and a failure while hidden starts no timer. A pending retry runs once immediately on reveal. Without `retry`, failure stops the cadence with `tick-failed`.
- `poke()` ticks immediately during any wait, including backoff and a pause. Pokes during a running tick request one extra tick if it succeeds. A failure still follows the retry policy.
- Both frame policies run synchronous callbacks. The loop's `stopped` promise resolves with `{ policyName, reason }` when the callback returns `"done"` or the loop is cancelled (`cancel()` or `dispose()`). A throw adds `cause` and sets `reason` to `"run-failed"`. Runs over 50 ms are measured as `spice.slow-frame:<name>` (`SLOW_FRAME_PREFIX`) at most once per minute per policy. Timeline errors leave the loop running.
- `VideoFramePolicyOptions` configures a `VideoFramePolicy`. Its `VideoFrameSource` can be an HTML video element. `VideoFrameInfo` contains playback time in seconds and the source's presented frame count. The returned `VideoFrameLoop` resolves `stopped` with `VideoFrameStopped`. Cancellation uses `cancelVideoFrameCallback` when available and ignores late callbacks.
- A cadence or frame loop that stops on a failure calls `report({ policyName, reason, errorClass })`; the default is one `console.warn` (`[scheduling] <name> stopped: <reason> (<errorClass>)`) that never includes the error's message. Stopping it yourself (`dispose`, `cancel`, an aborted signal) is never reported.

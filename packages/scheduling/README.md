# @usespice/scheduling

Named timing policies behind one clock seam: where deferred work runs, how long work may take, how failures are retried, how timers coalesce, how often to poll and when to draw. Every policy takes an optional `clock`, so tests drive time by hand. No React; only the frame policy and the document activity read browser globals, and only when used. `@usespice/core` builds its store boundaries (`store.notify`, `store.unobserved`, `store.member-unobserved`) on it.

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
| `createCadencePolicy({ name, intervalMs, unfocusedIntervalMs?, hiddenIntervalMs?, activity?, retry?, jitter?, random?, leading?, report?, clock? })` | `start(tick, signal?)` gives `{ poke, dispose, stopped }`: a leading tick, then one interval for the current activity after each tick settles (stretched by jitter, drawn once per wait). An activity change re-times the wait from the same start and ticks at once when it is already due; `hiddenIntervalMs: null` pauses while hidden. A failed tick waits out `retry.schedule(failures)`, or without `retry` stops with `tick-failed`. `poke()` ticks now, or once more after a running tick. Without `activity` it counts as focused. |
| `createFramePolicy({ name, park?: "hidden" \| "hidden-or-blurred", report?, clock? })` | `arm(run)` gives `{ cancel, dispose, stopped }` and calls `run({ timestampMs, elapsedMs, frame })` on every animation frame until it returns `"done"` or throws (`run-failed`). It parks while the document is hidden (by default also while the window is blurred); parked time is not elapsed time. A run over 50 ms is measured as `spice.slow-frame:<name>` (`SLOW_FRAME_PREFIX`), at most once a minute per policy. Arming without `requestAnimationFrame` throws a `TypeError`. |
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

- Only `createTaskBoundaryPolicy` and `realClock` are original names; the original ships the other policies minified, so their names are ours (the behavior is proven against the original by the conformance suite).
- A cadence or frame loop that stops on a failure calls `report({ policyName, reason, errorClass })`; the default is one `console.warn` (`[scheduling] <name> stopped: <reason> (<errorClass>)`) that never includes the error's message. Stopping it yourself (`dispose`, `cancel`, an aborted signal) is never reported.

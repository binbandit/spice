import { createDocumentActivity } from "@/activity";
import type { Activity } from "@/activity";
import { checkPolicyName } from "@/checks";
import { realClock } from "@/clock";
import type { Clock, Disposable } from "@/clock";
import { createSlowFrameRecorder } from "@/slow-frame";
import { stopReportOf, warnStopped } from "@/stop-report";
import type { StopReport } from "@/stop-report";

export interface FrameInfo {
  readonly timestampMs: number;
  /** Time since the first frame, without the time spent parked. */
  readonly elapsedMs: number;
  /** 0 for the first frame, counting up. */
  readonly frame: number;
}

export interface FrameStopped {
  readonly policyName: string;
  readonly reason: "done" | "cancelled" | "run-failed";
  readonly cause?: unknown;
}

export interface FrameLoop extends Disposable {
  readonly cancel: () => void;
  readonly stopped: Promise<FrameStopped>;
}

export interface FramePolicy {
  readonly name: string;
  /** Runs `run` on every animation frame until it returns "done", throws, or the loop is cancelled. */
  readonly arm: (run: (frame: FrameInfo) => unknown) => FrameLoop;
}

export interface FramePolicyOptions {
  readonly name: string;
  readonly clock?: Clock;
  /** Called when a run throws and stops the loop; defaults to a console warning. */
  readonly report?: (report: StopReport) => void;
  /** When frames pause: while the document is hidden, or also while the window is blurred (the default). */
  readonly park?: "hidden" | "hidden-or-blurred";
}

/**
 * A named loop over animation frames: it parks while the document is hidden (or the window blurred), so parked
 * time never counts as elapsed, and puts a slow run on the performance timeline as `spice.slow-frame:<name>`.
 */
export const createFramePolicy = (options: FramePolicyOptions): FramePolicy => {
  const { name } = options;
  checkPolicyName(name);
  const clock = options.clock ?? realClock;
  const report = options.report ?? warnStopped;
  const parks =
    options.park === "hidden"
      ? (activity: Activity) => activity === "hidden"
      : (activity: Activity) => activity !== "focused";
  const measureSlow = createSlowFrameRecorder(name);
  const listeners = new Set<(parked: boolean, now: number) => void>();
  let subscription: Disposable | null = null;
  let parked = false;

  const activityChanged = (next: Activity) => {
    const shouldPark = parks(next);
    if (parked === shouldPark) {
      return;
    }
    parked = shouldPark;
    const now = clock.monotonicNow();
    for (const listener of listeners) {
      listener(parked, now);
    }
  };

  const arm = (run: (frame: FrameInfo) => unknown): FrameLoop => {
    if (typeof requestAnimationFrame !== "function") {
      throw new TypeError(
        `${name}: requestAnimationFrame is not available here; a frame policy runs in a browser or under a deterministic browser stage`
      );
    }
    const stopped = Promise.withResolvers<FrameStopped>();
    if (subscription === null) {
      const activity = createDocumentActivity();
      parked = parks(activity.read());
      subscription = activity.subscribe(activityChanged);
    }
    let live = true;
    let handle: number | null = null;
    let frame = 0;
    let firstTimestampMs: number | null = null;
    let parkedMs = 0;
    let parkedAt: number | null = parked ? clock.monotonicNow() : null;

    const cancelFrame = () => {
      if (handle !== null) {
        cancelAnimationFrame(handle);
        handle = null;
      }
    };
    const stop = (result: FrameStopped) => {
      if (!live) {
        return;
      }
      live = false;
      cancelFrame();
      listeners.delete(onParking);
      if (listeners.size === 0) {
        subscription?.dispose();
        subscription = null;
      }
      stopped.resolve(result);
    };
    const onFrame = (timestampMs: number) => {
      if (!live || parkedAt !== null) {
        return;
      }
      handle = null;
      if (firstTimestampMs === null) {
        // Elapsed time starts here: parking before the first frame does not count.
        firstTimestampMs = timestampMs;
        parkedMs = 0;
      }
      const info: FrameInfo = {
        elapsedMs: timestampMs - firstTimestampMs - parkedMs,
        frame,
        timestampMs,
      };
      frame += 1;
      const startMs = clock.monotonicNow();
      let result: unknown;
      try {
        result = run(info);
      } catch (error) {
        stop({ cause: error, policyName: name, reason: "run-failed" });
        report(stopReportOf(name, "run-failed", error));
        return;
      }
      measureSlow(startMs, clock.monotonicNow() - startMs);
      if (result === "done") {
        stop({ policyName: name, reason: "done" });
      } else if (live && parkedAt === null && handle === null) {
        handle = requestAnimationFrame(onFrame);
      }
    };
    const onParking = (shouldPark: boolean, now: number) => {
      if (shouldPark) {
        parkedAt = now;
        cancelFrame();
      } else if (parkedAt !== null) {
        parkedMs += now - parkedAt;
        parkedAt = null;
        handle = requestAnimationFrame(onFrame);
      }
    };
    listeners.add(onParking);
    if (parkedAt === null) {
      handle = requestAnimationFrame(onFrame);
    }

    const cancel = () => stop({ policyName: name, reason: "cancelled" });
    return { cancel, dispose: cancel, stopped: stopped.promise };
  };

  return Object.freeze({ arm, name });
};

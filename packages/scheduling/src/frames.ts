import { createDocumentActivity } from "@/activity";
import type { Activity } from "@/activity";
import { SLOW_FRAME_PREFIX } from "@/brand";
import { checkPolicyName } from "@/checks";
import { realClock } from "@/clock";
import type { Clock, Disposable } from "@/clock";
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

/** A run longer than this is a slow frame. */
const SLOW_FRAME_MS = 50;
/** At most one slow-frame measure per policy in this long. */
const SLOW_FRAME_EVERY_MS = 60_000;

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
  let lastSlowMs: number | null = null;

  const measureSlow = (startMs: number, durationMs: number) => {
    if (
      durationMs <= SLOW_FRAME_MS ||
      (lastSlowMs !== null && startMs - lastSlowMs < SLOW_FRAME_EVERY_MS) ||
      typeof performance.measure !== "function"
    ) {
      return;
    }
    lastSlowMs = startMs;
    performance.measure(`${SLOW_FRAME_PREFIX}${name}`, {
      duration: durationMs,
      start: startMs,
    });
  };

  const arm = (run: (frame: FrameInfo) => unknown): FrameLoop => {
    if (typeof requestAnimationFrame !== "function") {
      throw new TypeError(
        `${name}: requestAnimationFrame is not available here; a frame policy runs in a browser or under a deterministic browser stage`
      );
    }
    const stopped = Promise.withResolvers<FrameStopped>();
    const activity = createDocumentActivity();
    let live = true;
    let handle: number | null = null;
    let frame = 0;
    let firstTimestampMs: number | null = null;
    let parkedMs = 0;
    let parkedAt: number | null = parks(activity.read())
      ? clock.monotonicNow()
      : null;

    const cancelFrame = () => {
      if (handle !== null) {
        cancelAnimationFrame(handle);
        handle = null;
      }
    };
    const stop = (result: FrameStopped) => {
      live = false;
      cancelFrame();
      subscription.dispose();
      stopped.resolve(result);
    };
    const onFrame = (timestampMs: number) => {
      handle = null;
      if (!live) {
        return;
      }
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
      } else if (live && parkedAt === null) {
        handle = requestAnimationFrame(onFrame);
      }
    };
    const subscription = activity.subscribe((next) => {
      if (!live) {
        return;
      }
      const now = clock.monotonicNow();
      if (parks(next) && parkedAt === null) {
        parkedAt = now;
        cancelFrame();
      } else if (!parks(next) && parkedAt !== null) {
        parkedMs += now - parkedAt;
        parkedAt = null;
        handle = requestAnimationFrame(onFrame);
      }
    });
    if (parkedAt === null) {
      handle = requestAnimationFrame(onFrame);
    }

    const cancel = () => {
      if (live) {
        stop({ policyName: name, reason: "cancelled" });
      }
    };
    return { cancel, dispose: cancel, stopped: stopped.promise };
  };

  return Object.freeze({ arm, name });
};

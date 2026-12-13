import { checkPolicyName } from "@/checks";
import { realClock } from "@/clock";
import type { FrameLoop, FramePolicyOptions, FrameStopped } from "@/frames";
import { createSlowFrameRecorder } from "@/slow-frame";
import { stopReportOf, warnStopped } from "@/stop-report";

export interface VideoFrameInfo {
  /** Playback position in seconds. */
  readonly mediaTime: number;
  /** The source's cumulative count of frames submitted for presentation. */
  readonly presentedFrames: number;
}

/** The subset of an HTMLVideoElement used by a video frame policy. */
export interface VideoFrameSource {
  readonly requestVideoFrameCallback?: (
    callback: (now: number, metadata: VideoFrameInfo) => void
  ) => number;
  readonly cancelVideoFrameCallback?: (handle: number) => void;
}

export type VideoFrameStopped = FrameStopped;
export type VideoFrameLoop = FrameLoop;
export type VideoFramePolicyOptions = Omit<FramePolicyOptions, "park">;

export interface VideoFramePolicy {
  readonly name: string;
  /** Runs synchronously for each presented frame until "done", failure or cancellation. */
  readonly arm: (
    video: VideoFrameSource,
    run: (info: VideoFrameInfo) => unknown
  ) => VideoFrameLoop;
}

/** Follows frames supplied by the video itself, independent of the animation frame clock. */
export const createVideoFramePolicy = (
  options: VideoFramePolicyOptions
): VideoFramePolicy => {
  const { name, clock = realClock, report = warnStopped } = options;
  checkPolicyName(name);
  const measureSlow = createSlowFrameRecorder(name);

  const arm: VideoFramePolicy["arm"] = (video, run) => {
    const request = video.requestVideoFrameCallback;
    if (typeof request !== "function") {
      throw new TypeError(
        `${name}: requestVideoFrameCallback is not available on this video source`
      );
    }
    const stopped = Promise.withResolvers<VideoFrameStopped>();
    let live = true;
    let handle: number | null = null;

    const stop = (result: VideoFrameStopped) => {
      if (!live) {
        return;
      }
      live = false;
      if (handle !== null) {
        const current = handle;
        handle = null;
        video.cancelVideoFrameCallback?.(current);
      }
      stopped.resolve(result);
    };
    const schedule = () => {
      const next = request.call(video, onFrame);
      if (live) {
        handle = next;
      } else {
        video.cancelVideoFrameCallback?.(next);
      }
    };
    const onFrame = (_now: number, metadata: VideoFrameInfo) => {
      if (!live) {
        return;
      }
      handle = null;
      const { mediaTime, presentedFrames } = metadata;
      const start = clock.monotonicNow();
      let result: unknown;
      try {
        result = run({ mediaTime, presentedFrames });
      } catch (cause) {
        stop({ cause, policyName: name, reason: "run-failed" });
        report(stopReportOf(name, "run-failed", cause));
        return;
      }
      measureSlow(start, clock.monotonicNow() - start);
      if (result === "done") {
        stop({ policyName: name, reason: "done" });
      } else if (live) {
        schedule();
      }
    };

    schedule();
    const cancel = () => stop({ policyName: name, reason: "cancelled" });
    return { cancel, dispose: cancel, stopped: stopped.promise };
  };

  return Object.freeze({ arm, name });
};

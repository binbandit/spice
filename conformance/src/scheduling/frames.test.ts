// Frame policies: a named loop over animation frames that parks while the document is hidden (or blurred), reports
// how it stopped and measures slow frames (original document chunk, `ee` behind the exported `V`).

import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";

import type { FrameInfo, FrameLoop } from "@/impl/scheduling-types";
import { brand } from "@/support/brand";
import type { BrowserStage } from "@/support/browser-stage";
import { browserStage } from "@/support/browser-stage";
import { timerClock } from "@/support/clock";
import { required } from "@/support/required";
import { scheduling } from "@/support/scheduling";

const createFramePolicy = required(
  scheduling.createFramePolicy,
  "scheduling.createFramePolicy"
);

let stage: BrowserStage;
// Loops a test leaves running would otherwise wake on the next test's visibility and focus events.
const live: FrameLoop[] = [];
beforeEach(() => {
  stage = browserStage();
});
afterEach(() => {
  for (const loop of live.splice(0)) {
    loop.cancel();
  }
  stage.restore();
});

const arm = (
  policy: ReturnType<typeof createFramePolicy>,
  run: (frame: FrameInfo) => unknown
) => {
  const loop = policy.arm(run);
  live.push(loop);
  return loop;
};

/** A loop over `policy` that records each frame it is given. */
const recordFrames = (
  policy: ReturnType<typeof createFramePolicy>,
  until?: (frame: FrameInfo) => boolean
) => {
  const frames: FrameInfo[] = [];
  const loop = arm(policy, (frame) => {
    frames.push(frame);
    return until?.(frame) === true ? "done" : undefined;
  });
  return { frames, loop };
};

describe("frame policy", () => {
  test("a frame policy needs a lowercase segmented name", () => {
    expect(() => createFramePolicy({ name: "Frames" })).toThrow(TypeError);
    expect(() => createFramePolicy({ name: "Frames" })).toThrow(
      'name must be lowercase segments joined by "-" or ".", got "Frames"'
    );
    expect(createFramePolicy({ name: "test.frames" }).name).toBe("test.frames");
  });

  test("arming throws a TypeError where requestAnimationFrame is missing", () => {
    const policy = createFramePolicy({ name: "test.no-frames" });
    stage.removeFrames();
    expect(() => policy.arm(() => "done")).toThrow(TypeError);
    expect(() => policy.arm(() => "done")).toThrow(
      "test.no-frames: requestAnimationFrame is not available here; a frame policy runs in a browser or under a deterministic browser stage"
    );
  });

  test("run gets each frame's timestamp, the time since the first frame and a count; done stops the loop", async () => {
    const policy = createFramePolicy({
      clock: timerClock(),
      name: "test.count",
    });
    const { frames, loop } = recordFrames(policy, ({ frame }) => frame === 2);
    expect(stage.pendingFrames()).toBe(1);
    stage.frame(100);
    stage.frame(116);
    stage.frame(140);
    expect(frames).toEqual([
      { elapsedMs: 0, frame: 0, timestampMs: 100 },
      { elapsedMs: 16, frame: 1, timestampMs: 116 },
      { elapsedMs: 40, frame: 2, timestampMs: 140 },
    ]);
    expect(stage.pendingFrames()).toBe(0);
    expect(await loop.stopped).toEqual({
      policyName: "test.count",
      reason: "done",
    });
  });

  test("cancel and dispose stop the loop before its next frame", async () => {
    const policy = createFramePolicy({ name: "test.cancel" });
    const cancelled = recordFrames(policy);
    stage.frame(0);
    cancelled.loop.cancel();
    expect(stage.pendingFrames()).toBe(0);
    stage.frame(16);
    expect(cancelled.frames).toHaveLength(1);
    expect(await cancelled.loop.stopped).toEqual({
      policyName: "test.cancel",
      reason: "cancelled",
    });

    const disposed = recordFrames(policy);
    disposed.loop.dispose();
    disposed.loop.cancel();
    expect(stage.pendingFrames()).toBe(0);
    expect(await disposed.loop.stopped).toEqual({
      policyName: "test.cancel",
      reason: "cancelled",
    });
  });

  test("a run that throws stops the loop with run-failed and reports it", async () => {
    const reports: unknown[] = [];
    const policy = createFramePolicy({
      name: "test.throws",
      report: (report) => reports.push(report),
    });
    const error = new TypeError("frame broke");
    const loop = arm(policy, () => {
      throw error;
    });
    stage.frame(0);
    expect(stage.pendingFrames()).toBe(0);
    expect(await loop.stopped).toEqual({
      cause: error,
      policyName: "test.throws",
      reason: "run-failed",
    });
    expect(reports).toEqual([
      {
        errorClass: "TypeError",
        policyName: "test.throws",
        reason: "run-failed",
      },
    ]);
  });

  test("without a report, a failure warns on the console with the thrown value's class", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {
      // the warning under test
    });
    try {
      const policy = createFramePolicy({ name: "test.warns" });
      const loop = arm(policy, () => {
        // oxlint-disable-next-line no-throw-literal -- a thrown non-Error is reported by its typeof
        throw "not an error";
      });
      stage.frame(0);
      await loop.stopped;
      expect(warn.mock.calls).toEqual([
        ["[scheduling] test.warns stopped: run-failed (string)"],
      ]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("parking", () => {
  test("by default a hidden document or a blurred window parks the loop, and parked time is not elapsed time", () => {
    const clock = timerClock();
    const policy = createFramePolicy({ clock, name: "test.park" });
    const { frames } = recordFrames(policy);
    stage.frame(0);
    clock.advance(16);
    stage.frame(16);

    clock.advance(4);
    stage.blur();
    expect(stage.pendingFrames()).toBe(0);
    clock.advance(1000);
    stage.focus();
    expect(stage.pendingFrames()).toBe(1);
    clock.advance(16);
    stage.frame(1036);

    stage.hide();
    expect(stage.pendingFrames()).toBe(0);
    clock.advance(500);
    stage.show();
    clock.advance(16);
    stage.frame(1552);
    expect(frames.map(({ elapsedMs, frame }) => [frame, elapsedMs])).toEqual([
      [0, 0],
      [1, 16],
      [2, 36],
      [3, 52],
    ]);
  });

  test('park: "hidden" keeps running in a blurred window', () => {
    const policy = createFramePolicy({ name: "test.hidden", park: "hidden" });
    recordFrames(policy);
    stage.blur();
    expect(stage.pendingFrames()).toBe(1);
    stage.hide();
    expect(stage.pendingFrames()).toBe(0);
    stage.show();
    expect(stage.pendingFrames()).toBe(1);
  });

  test("a loop armed while parked waits for the document, and its elapsed time starts at its first frame", () => {
    const clock = timerClock();
    const policy = createFramePolicy({ clock, name: "test.armed-parked" });
    stage.hide();
    const { frames } = recordFrames(policy);
    expect(stage.pendingFrames()).toBe(0);
    clock.advance(500);
    stage.show();
    expect(stage.pendingFrames()).toBe(1);
    stage.frame(500);
    clock.advance(16);
    stage.frame(516);
    expect(frames.map(({ elapsedMs }) => elapsedMs)).toEqual([0, 16]);
  });

  test("a loop cancelled while parked stays stopped when the document returns", async () => {
    const policy = createFramePolicy({ name: "test.cancel-parked" });
    const { loop } = recordFrames(policy);
    stage.hide();
    loop.cancel();
    stage.show();
    expect(stage.pendingFrames()).toBe(0);
    const stopped = await loop.stopped;
    expect(stopped.reason).toBe("cancelled");
  });
});

describe("slow frames", () => {
  test("a run over 50 ms is measured under the policy's name, at most once a minute", () => {
    const prefix = required(brand.slowFramePrefix, "brand.slowFramePrefix");
    const measure = `${prefix}test.slow`;
    performance.clearMeasures(measure);
    const clock = timerClock();
    clock.advance(1000);
    const durations = [50, 60, 70];
    const policy = createFramePolicy({ clock, name: "test.slow" });
    arm(policy, () => {
      clock.advance(durations.shift() ?? 10);
    });
    stage.frame(1000);
    stage.frame(1050);
    stage.frame(1110);
    const measured = () =>
      performance
        .getEntriesByName(measure, "measure")
        .map(({ duration, startTime }) => [startTime, duration]);
    expect(measured()).toEqual([[1050, 60]]);

    clock.advance(60_000);
    durations.push(80);
    stage.frame(61_180);
    expect(measured()).toEqual([
      [1050, 60],
      [61_180, 80],
    ]);
    performance.clearMeasures(measure);
  });
});

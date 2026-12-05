import type { Unsubscribe } from "@usespice/rpc";

import type { Frame, Message } from "@/frame";
import { messageOf } from "@/frame";

/**
 * An ordered message duplex: what a MessagePort, a Tauri invoke plus channel, or a WebSocket provides. Both
 * directions must keep send order; snapshot-then-push relies on a reply never overtaking the pushes after it.
 */
export interface FrameLink {
  /** Posts one message. Throwing, or returning a rejected promise, fails what the message carried. */
  readonly send: (message: Message) => void | Promise<void>;
  /** Hears every message from the other side, in order, until unsubscribed. */
  readonly listen: (receive: (message: unknown) => void) => Unsubscribe;
}

/**
 * `"microtask"` queues the frames produced in one task and sends them as one batch; `"none"` sends each frame
 * on its own, which is molten's one-frame-per-message wire.
 */
export type Batching = "microtask" | "none";

export interface Outbox<F extends Frame> {
  readonly push: (frame: F) => void;
}

/** Sends frames through `deliver`, one at a time or batched per microtask. Order is always kept. */
export const createOutbox = <F extends Frame>(
  deliver: (frames: readonly F[]) => void,
  batching: Batching
): Outbox<F> => {
  if (batching === "none") {
    return {
      push: (frame) => {
        deliver([frame]);
      },
    };
  }
  let queued: F[] = [];
  const flush = () => {
    const frames = queued;
    queued = [];
    deliver(frames);
  };
  return {
    push: (frame) => {
      queued.push(frame);
      if (queued.length === 1) {
        queueMicrotask(flush);
      }
    },
  };
};

/**
 * Sends `frames` on `link`. If a batch cannot be sent (one payload that does not clone fails the whole
 * `postMessage`), its frames are retried one by one, so only the frames that cannot cross fail.
 */
export const sendFrames = async <F extends Frame>(
  link: FrameLink,
  frames: readonly F[],
  failed?: (frame: F, error: unknown) => void | Promise<void>
): Promise<void> => {
  try {
    await link.send(messageOf(frames));
  } catch (error) {
    if (frames.length === 1 && frames[0] !== undefined) {
      await failed?.(frames[0], error);
      return;
    }
    for (const frame of frames) {
      // One at a time, so order holds and each failure is isolated.
      // oxlint-disable-next-line no-await-in-loop
      await sendFrames(link, [frame], failed);
    }
  }
};

// `reportError` where the platform has it (browsers, Bun); elsewhere a throw on its own task.
const report = (error: unknown) => {
  if (typeof globalThis.reportError === "function") {
    globalThis.reportError(error);
    return;
  }
  queueMicrotask(() => {
    throw error;
  });
};

/**
 * Runs every listener even when one throws, so one bad listener cannot drop the rest of a batch; the error is
 * reported, not swallowed.
 */
export const notify = <T>(
  listeners: Iterable<(value: T) => void>,
  value: T
): void => {
  for (const listener of listeners) {
    try {
      listener(value);
    } catch (error) {
      report(error);
    }
  }
};

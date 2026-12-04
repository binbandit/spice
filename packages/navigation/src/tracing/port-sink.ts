import type { RenderEvent } from "@usespice/core";

import { RENDER_TRACE_MESSAGE } from "@/brand";
import type { FlushableSink } from "@/tracing/flushable";

/** Anything that takes structured-clone messages: a `MessagePort`, a `Worker`, a window. */
export interface MessageTarget {
  readonly postMessage: (message: unknown) => void;
}

export interface RenderTraceMessage {
  readonly type: typeof RENDER_TRACE_MESSAGE;
  readonly events: readonly RenderEvent[];
}

/** Posts render events to `target` as `{ type: "spice.render-trace", events }`, one message per task's worth. */
export const portSink = (target: MessageTarget): FlushableSink => {
  let batch: RenderEvent[] = [];
  let queued = false;
  const flush = (): Promise<void> => {
    queued = false;
    if (batch.length > 0) {
      const message: RenderTraceMessage = {
        events: batch,
        type: RENDER_TRACE_MESSAGE,
      };
      batch = [];
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port or a worker: no origin to name
      target.postMessage(message);
    }
    return Promise.resolve();
  };
  return {
    flush,
    record: (event) => {
      batch.push(event);
      if (!queued) {
        queued = true;
        queueMicrotask(flush);
      }
    },
  };
};

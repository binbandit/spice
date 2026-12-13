import type { ClientTransport } from "@usespice/rpc";

import { framesOf } from "@/frame";
import type { CallFrame, EventFrame, ReplyFrame } from "@/frame";
import { createOutbox, notify, sendFrames } from "@/link";
import type { Batching, FrameLink } from "@/link";

export interface FrameClientOptions {
  /** Calls made in one task share a message by default (`"microtask"`). */
  readonly batching?: Batching;
  /** Queue replies and events until release(). By default incoming frames dispatch immediately. */
  readonly holdIncoming?: boolean;
  /** Visible time per startup slice, in milliseconds. Defaults to 6. */
  readonly drainBudgetMs?: number;
  /** Hidden clients skip the time limit. Defaults to always visible. */
  readonly isHidden?: () => boolean;
  /** Monotonic milliseconds for the startup budget. Defaults to performance.now(). */
  readonly now?: () => number;
  /** Schedule a later task and return its cancellation function. Defaults to a zero-delay timer. */
  readonly scheduleDrain?: (run: () => void) => () => void;
}

/** A `ClientTransport` over a frame link, plus the controls a connection needs when the other side goes away. */
export interface FrameClient extends ClientTransport {
  /** Begin draining held frames in arrival order. Repeated calls have no effect. */
  readonly release: () => void;
  /** Discards queued frames and rejects waiting calls. An unreleased hold stays in effect. */
  readonly failPending: (reason: string) => void;
  /** Stops listening and fails pending and future calls with `reason`. */
  readonly close: (reason?: string) => void;
}

interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
}

const toError = (error: unknown) =>
  error instanceof Error ? error : new Error(String(error));

type Incoming = ReplyFrame | EventFrame;

const nextTask = (run: () => void) => {
  const handle = setTimeout(run, 0);
  return () => clearTimeout(handle);
};

const createStartupQueue = (
  options: FrameClientOptions,
  dispatch: (frame: Incoming) => void,
  ready: () => void
) => {
  const {
    drainBudgetMs = 6,
    isHidden = () => false,
    now = () => performance.now(),
    scheduleDrain = nextTask,
  } = options;
  const frames: Incoming[] = [];
  let head = 0;
  let held = true;
  let cancel: (() => void) | null = null;

  const drain = () => {
    cancel = null;
    let frame = frames[head];
    if (frame === undefined) {
      ready();
      return;
    }
    const start = now();
    for (;;) {
      head += 1;
      dispatch(frame);
      const next = frames[head];
      if (next === undefined) {
        break;
      }
      // Let the reply's promise chain finish before a subsequent push can reach its listeners.
      if (
        (frame.k === "reply" && next.k === "event") ||
        (!isHidden() && now() - start >= drainBudgetMs)
      ) {
        // Compact occasionally, keeping the total copying linear even with one frame per slice.
        if (head * 2 >= frames.length) {
          frames.splice(0, head);
          head = 0;
        }
        cancel = scheduleDrain(drain);
        return;
      }
      frame = next;
    }
    ready();
  };

  return {
    clear: () => {
      cancel?.();
      cancel = null;
      frames.length = 0;
      head = 0;
      if (!held) {
        ready();
      }
    },
    push: (frame: Incoming) => frames.push(frame),
    release: () => {
      if (held) {
        held = false;
        drain();
      }
    },
  };
};

/**
 * The client half of the frame protocol. `invoke` sends `{k:"call",id,ch,p}` and resolves with the reply's
 * `v` (the envelope) or rejects with its error string; `on` hears `{k:"event",ch,p}`.
 */
export const createFrameClient = (
  link: FrameLink,
  options: FrameClientOptions = {}
): FrameClient => {
  const pending = new Map<number, Pending>();
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  let lastId = 0;
  let closed: string | null = null;

  const reject = (id: number, error: Error) => {
    const call = pending.get(id);
    pending.delete(id);
    call?.reject(error);
  };

  const dispatch = (frame: Incoming) => {
    if (frame.k === "event") {
      notify(listeners.get(frame.ch) ?? [], frame.p);
      return;
    }
    const call = pending.get(frame.id);
    pending.delete(frame.id);
    if (frame.ok) {
      call?.resolve(frame.v);
    } else {
      call?.reject(new Error(String(frame.v)));
    }
  };

  let startup =
    options.holdIncoming === true
      ? createStartupQueue(options, dispatch, () => {
          startup = null;
        })
      : null;

  const stopListening = link.listen((message) => {
    const accept = startup?.push ?? dispatch;
    for (const frame of framesOf(message)) {
      if (closed !== null) {
        break;
      }
      if (frame.k !== "call") {
        accept(frame);
      }
    }
  });

  // `pending` decides whether a call is live. A call rejected while its frame was still queued (`close`,
  // `failPending`) is never sent: its caller was told it failed, so the server must not run it.
  const outbox = createOutbox<CallFrame>((frames) => {
    const live = frames.filter((frame) => pending.has(frame.id));
    if (live.length === 0) {
      return;
    }
    void sendFrames(link, live, (frame, error) => {
      reject(frame.id, toError(error));
    });
  }, options.batching ?? "microtask");

  const failPending = (reason: string) => {
    startup?.clear();
    const calls = [...pending.values()];
    pending.clear();
    for (const call of calls) {
      call.reject(new Error(reason));
    }
  };

  return {
    close: (reason = "the transport is closed") => {
      closed = reason;
      stopListening();
      failPending(reason);
      startup = null;
    },
    failPending,
    invoke: (ch, p) => {
      if (closed !== null) {
        return Promise.reject(new Error(closed));
      }
      lastId += 1;
      const id = lastId;
      const {
        promise,
        reject: rejectCall,
        resolve,
      } = Promise.withResolvers<unknown>();
      pending.set(id, { reject: rejectCall, resolve });
      outbox.push({ ch, id, k: "call", p });
      return promise;
    },
    on: (ch, listener) => {
      const set = listeners.get(ch) ?? new Set();
      listeners.set(ch, set);
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
    release: () => startup?.release(),
  };
};

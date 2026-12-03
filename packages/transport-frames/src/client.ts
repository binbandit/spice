import type { ClientTransport } from "@usespice/rpc";

import { framesOf } from "@/frame";
import type { CallFrame } from "@/frame";
import { createOutbox, notify, sendFrames } from "@/link";
import type { Batching, FrameLink } from "@/link";

export interface FrameClientOptions {
  /** Calls made in one task share a message by default (`"microtask"`). */
  readonly batching?: Batching;
}

/** A `ClientTransport` over a frame link, plus the controls a connection needs when the other side goes away. */
export interface FrameClient extends ClientTransport {
  /** Rejects every call still waiting for a reply with `reason`; the client stays usable. */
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

  const stopListening = link.listen((message) => {
    for (const frame of framesOf(message)) {
      if (frame.k === "event") {
        notify(listeners.get(frame.ch) ?? [], frame.p);
      } else if (frame.k === "reply") {
        const call = pending.get(frame.id);
        pending.delete(frame.id);
        if (frame.ok) {
          call?.resolve(frame.v);
        } else {
          call?.reject(new Error(String(frame.v)));
        }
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
  };
};

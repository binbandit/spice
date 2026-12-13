import type { Envelope, ServerTransport, Unsubscribe } from "@usespice/rpc";

import { framesOf, missDetail } from "@/frame";
import type { CallFrame, EventFrame, ReplyFrame } from "@/frame";
import { createOutbox, sendFrames } from "@/link";
import type { Batching, FrameLink, Outbox } from "@/link";

export interface FrameServerOptions {
  /** Replies and events produced in one task share a message by default (`"microtask"`). */
  readonly batching?: Batching;
  /** Install handlers for a missing channel before its lookup is retried. */
  readonly onMiss?: (channel: string) => void | Promise<void>;
  /** Misses with the same key share one installation across all links. Defaults to the channel. */
  readonly missKey?: (channel: string) => string;
}

/**
 * The server half of the frame protocol for any number of links. `serveEdge` installs its handlers on
 * `transport` once; each connected link is answered as its own sender, and broadcasts reach every link.
 */
export interface FrameServer<Sender> {
  readonly transport: ServerTransport<Sender>;
  /** Serves `link` with calls arriving as `sender`; the returned function disconnects it. */
  readonly connect: (link: FrameLink, sender: Sender) => Unsubscribe;
}

type Run<Sender> = (
  sender: Sender,
  payload: unknown
) => Promise<Envelope<unknown>>;
type ServerOutbox = Outbox<ReplyFrame | EventFrame>;

const describe = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const createLoader = (
  onMiss: NonNullable<FrameServerOptions["onMiss"]>,
  missKey: FrameServerOptions["missKey"]
) => {
  const loading = new Map<string, Promise<void>>();
  return (channel: string) => {
    const key = missKey?.(channel) ?? channel;
    const pending = loading.get(key);
    if (pending !== undefined) {
      return pending;
    }
    // Publish the promise before calling user code, even for a synchronous installer.
    const load = Promise.resolve()
      .then(() => onMiss(channel))
      .finally(() => {
        loading.delete(key);
      });
    loading.set(key, load);
    return load;
  };
};

export const createFrameServer = <Sender>(
  options: FrameServerOptions = {}
): FrameServer<Sender> => {
  const batching = options.batching ?? "microtask";
  const load =
    options.onMiss === undefined
      ? null
      : createLoader(options.onMiss, options.missKey);
  const handlers = new Map<string, Run<Sender>>();
  const outboxes = new Set<ServerOutbox>();

  const reply = (outbox: ServerOutbox, id: number, ok: boolean, v: unknown) => {
    if (outboxes.has(outbox)) {
      outbox.push({ id, k: "reply", ok, v });
    }
  };

  const answer = async (
    outbox: ServerOutbox,
    sender: Sender,
    call: CallFrame
  ) => {
    let run = handlers.get(call.ch);
    if (run === undefined && load !== null) {
      try {
        await load(call.ch);
      } catch (error) {
        reply(outbox, call.id, false, describe(error));
        return;
      }
      if (!outboxes.has(outbox)) {
        return;
      }
      run = handlers.get(call.ch);
    }
    if (run === undefined) {
      reply(outbox, call.id, false, missDetail(call.ch));
      return;
    }
    try {
      reply(outbox, call.id, true, await run(sender, call.p));
    } catch (error) {
      reply(outbox, call.id, false, String(error));
    }
  };

  const connect = (link: FrameLink, sender: Sender): Unsubscribe => {
    // A reply that cannot cross the link still settles its call; an event that cannot is dropped.
    const undeliverable = async (
      frame: ReplyFrame | EventFrame,
      error: unknown
    ) => {
      if (frame.k === "reply" && frame.ok && outboxes.has(outbox)) {
        await sendFrames(link, [
          {
            ...frame,
            ok: false,
            v: `the reply could not be sent: ${describe(error)}`,
          },
        ]);
      }
    };
    const outbox = createOutbox<ReplyFrame | EventFrame>((frames) => {
      if (outboxes.has(outbox)) {
        void sendFrames(link, frames, undeliverable);
      }
    }, batching);
    outboxes.add(outbox);
    const stopListening = link.listen((message) => {
      for (const frame of framesOf(message)) {
        if (frame.k === "call") {
          void answer(outbox, sender, frame);
        }
      }
    });
    return () => {
      stopListening();
      outboxes.delete(outbox);
    };
  };

  return {
    connect,
    transport: {
      broadcast: (ch, p) => {
        for (const outbox of outboxes) {
          outbox.push({ ch, k: "event", p });
        }
      },
      handle: (ch, run) => {
        handlers.set(ch, run);
      },
      removeHandler: (ch) => {
        handlers.delete(ch);
      },
    },
  };
};

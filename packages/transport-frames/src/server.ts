import type { Envelope, ServerTransport, Unsubscribe } from "@usespice/rpc";

import { framesOf, missDetail } from "@/frame";
import type { CallFrame, EventFrame, ReplyFrame } from "@/frame";
import { createOutbox, sendFrames } from "@/link";
import type { Batching, FrameLink, Outbox } from "@/link";

export interface FrameServerOptions {
  /** Replies and events produced in one task share a message by default (`"microtask"`). */
  readonly batching?: Batching;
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

const describe = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export const createFrameServer = <Sender>(
  options: FrameServerOptions = {}
): FrameServer<Sender> => {
  const batching = options.batching ?? "microtask";
  const handlers = new Map<string, Run<Sender>>();
  const outboxes = new Set<Outbox<ReplyFrame | EventFrame>>();

  const answer = async (
    outbox: Outbox<ReplyFrame>,
    sender: Sender,
    call: CallFrame
  ) => {
    const run = handlers.get(call.ch);
    if (run === undefined) {
      outbox.push({
        id: call.id,
        k: "reply",
        ok: false,
        v: missDetail(call.ch),
      });
      return;
    }
    try {
      outbox.push({
        id: call.id,
        k: "reply",
        ok: true,
        v: await run(sender, call.p),
      });
    } catch (error) {
      outbox.push({ id: call.id, k: "reply", ok: false, v: String(error) });
    }
  };

  const connect = (link: FrameLink, sender: Sender): Unsubscribe => {
    // A reply that cannot cross the link still settles its call; an event that cannot is dropped.
    const undeliverable = async (
      frame: ReplyFrame | EventFrame,
      error: unknown
    ) => {
      if (frame.k === "reply" && frame.ok) {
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
      void sendFrames(link, frames, undeliverable);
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

import { channelName, envelopeField } from "@/brand";
import type { DevtoolsChannel } from "@/channel/channel";

/** Anything with `postMessage` and `message` events: BroadcastChannel, MessagePort, Worker. */
export interface MessagePortLike {
  readonly postMessage: (message: unknown) => void;
  readonly addEventListener: (
    type: "message",
    listener: (event: MessageEvent) => void
  ) => void;
  readonly removeEventListener: (
    type: "message",
    listener: (event: MessageEvent) => void
  ) => void;
  readonly close?: () => void;
}

export const defaultChannelName = channelName;

// Envelopes keep our traffic apart from whatever else shares the port, and mark which side sent it so a window
// that posts to itself does not hear its own messages.
interface Envelope {
  readonly [envelopeField]: "process" | "panel";
  readonly message: unknown;
}

const isEnvelope = (value: unknown): value is Envelope =>
  typeof value === "object" &&
  value !== null &&
  envelopeField in value &&
  "message" in value;

export type ChannelSide = Envelope[typeof envelopeField];

/** A channel over a port; `side` is the end this is (the collector is `process`). */
export const portChannel = <Out>(
  port: MessagePortLike,
  side: ChannelSide
): DevtoolsChannel<Out> => {
  const handlers = new Set<(event: MessageEvent) => void>();
  return {
    close: () => {
      for (const handler of handlers) {
        port.removeEventListener("message", handler);
      }
      handlers.clear();
      port.close?.();
    },
    listen: (listener) => {
      const handler = (event: MessageEvent) => {
        const data: unknown = event.data;
        if (isEnvelope(data) && data[envelopeField] !== side) {
          listener(data.message);
        }
      };
      handlers.add(handler);
      port.addEventListener("message", handler);
      return () => {
        handlers.delete(handler);
        port.removeEventListener("message", handler);
      };
    },
    send: (message) => {
      const envelope: Envelope = { [envelopeField]: side, message };
      port.postMessage(envelope);
    },
  };
};

/** Same-origin tabs: the app and a standalone panel page meet on a named BroadcastChannel. */
export const broadcastChannel = <Out>(
  side: ChannelSide,
  name = defaultChannelName
): DevtoolsChannel<Out> => portChannel(new BroadcastChannel(name), side);

/** Cross-window (an iframe or opener): posts to `target` and hears only messages from it, from `origin`. */
export const windowChannel = <Out>(
  target: Window,
  side: ChannelSide,
  origin: string
): DevtoolsChannel<Out> => {
  const wrapped = new Map<
    (event: MessageEvent) => void,
    (event: MessageEvent) => void
  >();
  const port: MessagePortLike = {
    addEventListener: (type, listener) => {
      const filtered = (event: MessageEvent) => {
        if (
          event.source === target &&
          (origin === "*" || event.origin === origin)
        ) {
          listener(event);
        }
      };
      wrapped.set(listener, filtered);
      window.addEventListener(type, filtered);
    },
    postMessage: (message) => target.postMessage(message, origin),
    removeEventListener: (type, listener) => {
      const filtered = wrapped.get(listener);
      if (filtered !== undefined) {
        wrapped.delete(listener);
        window.removeEventListener(type, filtered);
      }
    },
  };
  return portChannel<Out>(port, side);
};

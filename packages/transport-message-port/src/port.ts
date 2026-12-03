import type { ServerTransport, Unsubscribe } from "@usespice/rpc";
import {
  createFrameClient,
  createFrameServer,
} from "@usespice/transport-frames";
import type {
  FrameClient,
  FrameClientOptions,
  FrameLink,
  FrameServerOptions,
} from "@usespice/transport-frames";

interface PortMessage {
  readonly data: unknown;
}

/**
 * A DOM-style port: `MessagePort`, `Worker`, a worker's `self`, Node's and Bun's `worker_threads` ports.
 * Ports are started on connect, so queued messages flow.
 */
export interface EventTargetPort {
  readonly postMessage: (message: unknown) => void;
  readonly addEventListener: (
    type: "message",
    listener: (event: PortMessage) => void
  ) => void;
  readonly removeEventListener: (
    type: "message",
    listener: (event: PortMessage) => void
  ) => void;
  readonly start?: () => void;
}

/**
 * An emitter-style port: Electron's `MessagePortMain` and `process.parentPort` (listeners get `{ data }`), and
 * Node's `worker_threads` `Worker` (listeners get the value itself). Both are read correctly.
 */
export interface EmitterPort {
  readonly postMessage: (message: unknown) => void;
  readonly on: (
    event: "message",
    listener: (value: unknown) => void
  ) => unknown;
  readonly off: (
    event: "message",
    listener: (value: unknown) => void
  ) => unknown;
  readonly start?: () => void;
}

export type Port = EventTargetPort | EmitterPort;

// Only frames (objects with `k`) and batches (arrays) cross a link, so an object with `data` and no `k` can
// only be an Electron message event wrapping one.
const unwrap = (value: unknown): unknown =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  "data" in value &&
  !("k" in value)
    ? value.data
    : value;

/** A frame link over a port. Messages are structured clones, so bytes, dates and maps cross intact. */
export const portLink = (port: Port): FrameLink => ({
  listen: (receive) => {
    const listener = (event: PortMessage) => {
      receive(event.data);
    };
    if ("addEventListener" in port) {
      port.addEventListener("message", listener);
      port.start?.();
      return () => {
        port.removeEventListener("message", listener);
      };
    }
    const emitted = (value: unknown) => {
      receive(unwrap(value));
    };
    port.on("message", emitted);
    port.start?.();
    return () => {
      port.off("message", emitted);
    };
  },
  send: (message) => {
    port.postMessage(message);
  },
});

/** The client end: a `ClientTransport` for `bridgeEdge` over `port`. */
export const connectPort = (
  port: Port,
  options?: FrameClientOptions
): FrameClient => createFrameClient(portLink(port), options);

/** Serves edges to any number of ports; each port's calls arrive as the sender it was connected with. */
export interface PortServer<Sender> {
  readonly transport: ServerTransport<Sender>;
  readonly connect: (port: Port, sender: Sender) => Unsubscribe;
}

export const createPortServer = <Sender>(
  options?: FrameServerOptions
): PortServer<Sender> => {
  const server = createFrameServer<Sender>(options);
  return {
    connect: (port, sender) => server.connect(portLink(port), sender),
    transport: server.transport,
  };
};

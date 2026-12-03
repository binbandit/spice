import type { ClientTransport, Envelope, ServerTransport } from "@usespice/rpc";

export interface MemoryTransportOptions {
  /**
   * Structured-clone every payload, reply and event, as a MessagePort would (default `true`). Values that
   * could not cross a real transport fail here too, and no side can mutate what the other holds.
   */
  readonly clone?: boolean;
}

/** A server and any number of clients in one realm, for tests and single-process apps. */
export interface MemoryTransport<Sender> {
  readonly server: ServerTransport<Sender>;
  /** A client whose calls reach the server as `sender`. Every client hears every broadcast. */
  readonly connect: (sender: Sender) => ClientTransport;
}

type Run<Sender> = (
  sender: Sender,
  payload: unknown
) => Promise<Envelope<unknown>>;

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
 * Handlers run synchronously inside `invoke` and broadcasts reach listeners before `broadcast` returns. A
 * channel nobody handles rejects with `no handler for <channel>`, like the frame transports.
 */
export const createMemoryTransport = <Sender>(
  options: MemoryTransportOptions = {}
): MemoryTransport<Sender> => {
  const copy: <T>(value: T) => T =
    options.clone === false
      ? (value) => value
      : (value) => structuredClone(value);
  const handlers = new Map<string, Run<Sender>>();
  const listeners = new Map<string, Set<(payload: unknown) => void>>();

  const server: ServerTransport<Sender> = {
    broadcast: (channel, payload) => {
      const delivered = copy(payload);
      for (const listener of listeners.get(channel) ?? []) {
        try {
          listener(delivered);
        } catch (error) {
          report(error);
        }
      }
    },
    handle: (channel, run) => {
      handlers.set(channel, run);
    },
    removeHandler: (channel) => {
      handlers.delete(channel);
    },
  };

  const connect = (sender: Sender): ClientTransport => ({
    invoke: async (channel, payload) => {
      const run = handlers.get(channel);
      if (run === undefined) {
        throw new Error(`no handler for ${channel}`);
      }
      return copy(await run(sender, copy(payload)));
    },
    on: (channel, listener) => {
      const set = listeners.get(channel) ?? new Set();
      listeners.set(channel, set);
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
  });

  return { connect, server };
};

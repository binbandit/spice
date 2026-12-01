import type { ClientTransport, Envelope, ServerTransport } from "@/impl/types";

type Handler<Sender> = (
  sender: Sender,
  payload: unknown
) => Promise<Envelope<unknown>>;

/**
 * A client and a server transport wired together in memory, standing in for Electron IPC: invoking a channel
 * nobody handles rejects the way `ipcRenderer.invoke` does, and every call is logged.
 */
export const memoryTransport = <Sender>(sender: Sender) => {
  const handlers = new Map<string, Handler<Sender>>();
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const calls: { readonly channel: string; readonly payload: unknown }[] = [];

  const server: ServerTransport<Sender> = {
    broadcast: (channel, payload) => {
      for (const listener of listeners.get(channel) ?? []) {
        listener(payload);
      }
    },
    handle: (channel, run) => {
      handlers.set(channel, run);
    },
    removeHandler: (channel) => {
      handlers.delete(channel);
    },
  };

  const client: ClientTransport = {
    invoke: (channel, payload) => {
      calls.push({ channel, payload });
      const handler = handlers.get(channel);
      if (handler === undefined) {
        return Promise.reject(
          new Error(`No handler registered for '${channel}'`)
        );
      }
      return handler(sender, payload);
    },
    on: (channel, listener) => {
      const set = listeners.get(channel) ?? new Set();
      listeners.set(channel, set);
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
  };

  return { calls, client, handlers, server };
};

import type { ClientTransport, Envelope, ServerTransport } from "@/impl/types";

type Handler<Sender> = (
  sender: Sender,
  payload: unknown
) => Promise<Envelope<unknown>>;

const missDetail = (channel: string) =>
  `No handler registered for '${channel}'`;
// Memory delivery is synchronous: everything sent has already arrived.
const settle = (): Promise<void> => Promise.resolve();

/**
 * A client and a server transport wired together in memory, standing in for Electron IPC: invoking a channel
 * nobody handles rejects the way `ipcRenderer.invoke` does, and every call is logged.
 *
 * Seams for other wires (app-arch runs the rpc tests over real transports by swapping this module):
 * `settle()` resolves once everything sent so far has been delivered (at once here), and `missDetail(channel)` is
 * the error message the wire gives for a channel nobody handles.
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
        return Promise.reject(new Error(missDetail(channel)));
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

  return { calls, client, handlers, missDetail, server, settle };
};

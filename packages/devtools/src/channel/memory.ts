import type { DevtoolsChannel } from "@/channel/channel";

/** Two connected ends in one realm, delivering synchronously. Used by the in-page overlay and tests. */
export const memoryChannelPair = <A, B>(): readonly [
  DevtoolsChannel<A>,
  DevtoolsChannel<B>,
] => {
  const listeners = [
    new Set<(m: unknown) => void>(),
    new Set<(m: unknown) => void>(),
  ] as const;
  let closed = false;
  const end = <Out>(own: 0 | 1): DevtoolsChannel<Out> => ({
    close: () => {
      closed = true;
      listeners[0].clear();
      listeners[1].clear();
    },
    listen: (listener) => {
      listeners[own].add(listener);
      return () => {
        listeners[own].delete(listener);
      };
    },
    send: (message) => {
      if (closed) {
        return;
      }
      for (const listener of listeners[own === 0 ? 1 : 0]) {
        listener(message);
      }
    },
  });
  return [end<A>(0), end<B>(1)];
};

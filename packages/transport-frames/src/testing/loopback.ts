import type { FrameLink } from "@/link";

/**
 * Two in-process links joined like a MessageChannel: each message is structured-cloned and delivered on a
 * later macrotask, in order. `sent` counts messages per direction so tests can see batching.
 */
export const loopback = () => {
  const ends = [
    new Set<(message: unknown) => void>(),
    new Set<(message: unknown) => void>(),
  ] as const;
  const sent = { a: 0, b: 0 };
  const end = (self: 0 | 1, side: "a" | "b"): FrameLink => ({
    listen: (receive) => {
      ends[self].add(receive);
      return () => {
        ends[self].delete(receive);
      };
    },
    send: (message) => {
      const copy = structuredClone(message);
      sent[side] += 1;
      setTimeout(() => {
        for (const receive of ends[self === 0 ? 1 : 0]) {
          receive(copy);
        }
      }, 0);
    },
  });
  return { a: end(0, "a"), b: end(1, "b"), sent };
};

/** Resolves after every message queued so far on a loopback has been delivered. */
export const drained = (): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(() => resolve(undefined), 0);
  return promise;
};

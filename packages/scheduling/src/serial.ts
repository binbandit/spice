import { checkPolicyName } from "@/checks";

export interface SerialPolicy {
  readonly name: string;
  /** Runs `work` after every earlier unkeyed run settled. */
  readonly run: <T>(work: () => T | Promise<T>) => Promise<T>;
  /** Runs `work` after every earlier run with the same key settled; lanes do not wait for each other. */
  readonly runKeyed: <T>(
    key: unknown,
    work: () => T | Promise<T>
  ) => Promise<T>;
  /** Resolves once the lane for `key` (or every lane) is idle. */
  readonly settled: (key?: unknown) => Promise<void>;
}

const unkeyed: unique symbol = Symbol("unkeyed lane");

// A lane's tail must not reject: a failed run does not block the runs queued behind it.
const quietly = async (work: Promise<unknown>): Promise<void> => {
  try {
    await work;
  } catch {
    // the caller of the failed run gets its rejection
  }
};

export const createSerialPolicy = (options: {
  readonly name: string;
}): SerialPolicy => {
  checkPolicyName(options.name);
  const tails = new Map<unknown, Promise<void>>();

  const runKeyed = <T>(
    key: unknown,
    work: () => T | Promise<T>
  ): Promise<T> => {
    const previous = tails.get(key);
    const result = (async () => {
      await previous;
      return work();
    })();
    const tail = quietly(result);
    tails.set(key, tail);
    void (async () => {
      await tail;
      if (tails.get(key) === tail) {
        tails.delete(key);
      }
    })();
    return result;
  };

  return Object.freeze({
    name: options.name,
    run: <T>(work: () => T | Promise<T>) => runKeyed(unkeyed, work),
    runKeyed,
    settled: async (key?: unknown) => {
      await (key === undefined ? Promise.all(tails.values()) : tails.get(key));
    },
  });
};

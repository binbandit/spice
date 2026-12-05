export interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
}

export const deferred = <T>(): Deferred<T> => Promise.withResolvers<T>();

/** Resolves after every queued microtask (and the microtasks they queue) has run. */
export const flushMicrotasks = (): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, 0);
  return promise;
};

/** Resolves after `ms` milliseconds of real time. */
export const sleep = (ms: number): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, ms);
  return promise;
};

/** A promise that never settles, for suspending React forever. */
export const never: Promise<never> = Promise.withResolvers<never>().promise;

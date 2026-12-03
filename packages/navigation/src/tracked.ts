const ignore = (): undefined => undefined;

/**
 * A thenable whose `status`, `value` and `reason` flip synchronously when it settles: the fields React's `use`
 * reads, so a view whose loader already settled renders without suspending.
 */
export class Tracked<T> implements PromiseLike<T> {
  status: "pending" | "fulfilled" | "rejected" = "pending";
  value?: T;
  reason?: unknown;
  readonly #promise: Promise<T>;
  readonly #resolve: (value: T) => void;
  readonly #reject: (reason: unknown) => void;

  constructor() {
    const { promise, reject, resolve } = Promise.withResolvers<T>();
    // A rejection nobody reads (a view that never rendered) is reported through the runtime, not as unhandled.
    promise.catch(ignore);
    this.#promise = promise;
    this.#resolve = resolve;
    this.#reject = reject;
  }

  static fulfilled<T>(value: T): Tracked<T> {
    const tracked = new Tracked<T>();
    tracked.fulfil(value);
    return tracked;
  }

  // oxlint-disable-next-line unicorn/no-thenable -- being a thenable is the point: React's `use` and `await` adopt it
  then<A = T, B = never>(
    onFulfilled?: ((value: T) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null
  ): Promise<A | B> {
    // oxlint-disable-next-line promise/prefer-catch -- this implements PromiseLike.then, which takes both handlers
    return this.#promise.then(onFulfilled, onRejected);
  }

  fulfil(value: T): void {
    if (this.status === "pending") {
      this.status = "fulfilled";
      this.value = value;
      this.#resolve(value);
    }
  }

  fail(reason: unknown): void {
    if (this.status === "pending") {
      this.status = "rejected";
      this.reason = reason;
      this.#reject(reason);
    }
  }
}

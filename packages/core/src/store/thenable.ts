/** A thenable React's `use` reads synchronously once settled, through the `status`/`value` fields React itself uses. */
export interface SuspenseThenable<T> extends PromiseLike<T> {
  readonly status: "pending" | "fulfilled";
  readonly value?: T;
}

/** A promise-backed thenable whose `status`/`value` flip synchronously when it is fulfilled. */
export class Thenable<T> implements SuspenseThenable<T> {
  status: "pending" | "fulfilled" = "pending";
  value?: T;
  readonly #promise: Promise<T>;
  readonly #resolve: (value: T) => void;

  constructor() {
    const { promise, resolve } = Promise.withResolvers<T>();
    this.#promise = promise;
    this.#resolve = resolve;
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
}

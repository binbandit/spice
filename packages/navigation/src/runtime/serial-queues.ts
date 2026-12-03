import { detach } from "@/detach";

const after = async (
  previous: Promise<void> | undefined,
  run: () => Promise<unknown>
): Promise<void> => {
  // A tail never rejects (below), so the queue keeps going after a failure.
  await previous;
  try {
    await run();
  } catch {
    // The work reports its own failures (open reports through onEntrypointError).
  }
};

/** Work per key that runs one after another: each starts once the previous one settled, either way. */
export class SerialQueues {
  readonly #tails = new Map<string, Promise<void>>();

  enqueue(key: string, run: () => Promise<unknown>): void {
    const tail = after(this.#tails.get(key), run);
    this.#tails.set(key, tail);
    detach(this.#forget(key, tail));
  }

  async #forget(key: string, tail: Promise<void>): Promise<void> {
    await tail;
    if (this.#tails.get(key) === tail) {
      this.#tails.delete(key);
    }
  }
}

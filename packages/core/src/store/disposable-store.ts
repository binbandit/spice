import type { Observation } from "@/store/observation";
import { SourceStore } from "@/store/source-store";
import type { DisposableStore } from "@/store/types";

/** A store built with `onDispose`: `dispose()` ends observation now, then runs `onDispose`, once. */
export class DisposableSourceStore<T>
  extends SourceStore<T>
  implements DisposableStore<T>
{
  readonly #observation: Observation | null;
  readonly #onDispose: () => void;
  #disposed = false;

  constructor(
    initial: T,
    name: string,
    observation: Observation | null,
    onDispose: () => void
  ) {
    super(initial, name, observation);
    this.#observation = observation;
    this.#onDispose = onDispose;
  }

  readonly dispose = (): void => {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    try {
      this.#observation?.close();
    } finally {
      this.#onDispose();
    }
  };
}

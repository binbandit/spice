import type { Disposable } from "@/clock";

/** At most one pending timer: arming replaces it, and after `dispose` nothing arms again. */
export class TimerSlot {
  #timer: Disposable | null = null;
  #disposed = false;

  get disposed(): boolean {
    return this.#disposed;
  }

  arm(timer: Disposable): void {
    if (this.#disposed) {
      timer.dispose();
      return;
    }
    this.#timer?.dispose();
    this.#timer = timer;
  }

  /** The armed timer fired: nothing is pending any more. */
  fired(): void {
    this.#timer = null;
  }

  dispose(): void {
    this.#disposed = true;
    this.#timer?.dispose();
    this.#timer = null;
  }
}

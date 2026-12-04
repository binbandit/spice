/**
 * One navigation in progress over some keys (slot names, `tileset:<id>`). A newer navigation over an overlapping
 * key supersedes it: its signal aborts (resolve hooks, leave-guard confirms) and the loader runs it owned are let
 * go, which aborts those still in flight that nothing else owns.
 */
export class Attempt {
  readonly ticket: number;
  readonly keys: readonly string[];
  readonly #controller = new AbortController();
  readonly #releases: (() => void)[] = [];
  readonly #onEnd: (attempt: Attempt) => void;

  constructor(
    ticket: number,
    keys: readonly string[],
    onEnd: (attempt: Attempt) => void
  ) {
    this.ticket = ticket;
    this.keys = keys;
    this.#onEnd = onEnd;
  }

  get signal(): AbortSignal {
    return this.#controller.signal;
  }

  /** Still the newest navigation over its keys. */
  get current(): boolean {
    return !this.#controller.signal.aborted;
  }

  /** Holds `release` until the attempt ends or is superseded. */
  own(release: () => void): void {
    if (this.current) {
      this.#releases.push(release);
    } else {
      release();
    }
  }

  supersede(): void {
    this.#controller.abort();
    this.end();
  }

  end(): void {
    for (const release of this.#releases.splice(0)) {
      release();
    }
    this.#onEnd(this);
  }
}

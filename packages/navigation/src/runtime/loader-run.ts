import { isRedirect } from "@/links/outcomes";
import type { Redirect } from "@/links/outcomes";
import { Tracked } from "@/tracked";

export type LoadOutcome =
  | { readonly kind: "value"; readonly value: unknown }
  | { readonly kind: "redirect"; readonly redirect: Redirect }
  | { readonly kind: "rejected"; readonly error: unknown }
  | { readonly kind: "aborted" };

const valueOutcome = (value: unknown): LoadOutcome =>
  isRedirect(value)
    ? { kind: "redirect", redirect: value }
    : { kind: "value", value };

const failureOutcome = (error: unknown, signal: AbortSignal): LoadOutcome => {
  if (isRedirect(error)) {
    return { kind: "redirect", redirect: error };
  }
  return signal.aborted ? { kind: "aborted" } : { error, kind: "rejected" };
};

const isPromiseLike = (value: unknown): value is PromiseLike<unknown> =>
  ((typeof value === "object" && value !== null) ||
    typeof value === "function") &&
  "then" in value &&
  typeof value.then === "function";

export type ViewLoad = Extract<LoadOutcome, { kind: "value" | "redirect" }>;

/**
 * One run of an entrypoint's loader. Owners (opens and prepares) keep an in-flight run alive: when the last one
 * lets go before it settles, its signal aborts. A settled run is never aborted.
 */
export class LoaderRun {
  readonly controller = new AbortController();
  /** What a view reads with `use`. */
  readonly value = new Tracked<ViewLoad>();
  readonly settled: Promise<LoadOutcome>;
  outcome: LoadOutcome | null = null;
  #owners = 0;
  readonly #onAbandoned: (run: LoaderRun) => void;

  constructor(
    load: (signal: AbortSignal) => unknown,
    onAbandoned: (run: LoaderRun) => void
  ) {
    this.#onAbandoned = onAbandoned;
    const { signal } = this.controller;
    let result: unknown;
    try {
      result = load(signal);
    } catch (error) {
      this.settled = Promise.resolve(
        this.#settle(failureOutcome(error, signal))
      );
      return;
    }
    if (!isPromiseLike(result)) {
      this.settled = Promise.resolve(this.#settle(valueOutcome(result)));
      return;
    }
    this.settled = this.#settleLater(result, signal);
  }

  async #settleLater(
    result: PromiseLike<unknown>,
    signal: AbortSignal
  ): Promise<LoadOutcome> {
    try {
      return this.#settle(valueOutcome(await result));
    } catch (error) {
      return this.#settle(failureOutcome(error, signal));
    }
  }

  /** Keeps the run alive until the returned release (idempotent) is called. */
  own(): () => void {
    this.#owners += 1;
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      this.#owners -= 1;
      if (this.#owners === 0 && this.outcome === null) {
        // Forgotten first, so a navigation that an abort listener starts gets a run of its own.
        this.#onAbandoned(this);
        this.controller.abort();
      }
    };
  }

  #settle(outcome: LoadOutcome): LoadOutcome {
    this.outcome = outcome;
    if (outcome.kind === "value" || outcome.kind === "redirect") {
      this.value.fulfil(outcome);
    } else {
      this.value.fail(
        outcome.kind === "rejected"
          ? outcome.error
          : this.controller.signal.reason
      );
    }
    return outcome;
  }
}

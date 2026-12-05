import { onAbort } from "@/abort";
import type { Activity, ActivitySource } from "@/activity";
import type { CadenceLoop, CadenceStopped } from "@/cadence";
import type { Clock, Disposable } from "@/clock";
import type { RetryPolicy } from "@/retry";
import { stopReportOf } from "@/stop-report";
import type { StopReport } from "@/stop-report";

/** A cadence policy's options, checked and defaulted. */
export interface CadenceConfig {
  readonly name: string;
  readonly clock: Clock;
  readonly report: (report: StopReport) => void;
  /** Per activity; null pauses. */
  readonly intervals: Readonly<Record<Activity, number | null>>;
  readonly retry: RetryPolicy | null;
  readonly activity: ActivitySource;
  /** The factor one wait's interval is stretched by (jitter), drawn once per wait. */
  readonly stretch: () => number;
}

/** The wait in progress: an interval (re-timed when the activity changes) or a retry's backoff. */
interface Wait {
  readonly kind: "interval" | "retry";
  readonly timer: Disposable;
}

/** One started cadence: ticking, or waiting for its next tick, until it stops. */
export class CadenceRun {
  readonly loop: CadenceLoop;
  readonly #config: CadenceConfig;
  readonly #tick: () => Promise<unknown>;
  readonly #stopped = Promise.withResolvers<CadenceStopped>();
  #state: "waiting" | "ticking" | "stopped" = "waiting";
  #wait: Wait | null = null;
  /** When the current wait started: the last tick's settling (or the start). */
  #fromMs: number;
  #stretch = 1;
  #failures = 0;
  #poked = false;
  #subscription: Disposable | null = null;
  #aborts: Disposable | null = null;

  constructor(
    config: CadenceConfig,
    tick: () => Promise<unknown>,
    signal: AbortSignal | undefined,
    leading: boolean
  ) {
    this.#config = config;
    this.#tick = tick;
    this.#fromMs = config.clock.monotonicNow();
    this.loop = {
      dispose: () => this.#dispose(),
      poke: () => this.#poke(),
      stopped: this.#stopped.promise,
    };
    if (signal?.aborted === true) {
      this.#dispose();
      return;
    }
    this.#subscription = config.activity.subscribe(() => {
      if (this.#state === "waiting" && this.#wait?.kind !== "retry") {
        this.#waitInterval();
      }
    });
    this.#aborts = onAbort(signal, () => this.#dispose());
    if (leading) {
      this.#runTick();
    } else {
      this.#waitInterval();
    }
  }

  #dispose(): void {
    this.#stop({ policyName: this.#config.name, reason: "disposed" });
  }

  #poke(): void {
    if (this.#state === "waiting") {
      this.#runTick();
    } else if (this.#state === "ticking") {
      this.#poked = true;
    }
  }

  #stop(result: CadenceStopped): void {
    if (this.#state === "stopped") {
      return;
    }
    this.#state = "stopped";
    this.#clearWait();
    this.#subscription?.dispose();
    this.#aborts?.dispose();
    this.#stopped.resolve(result);
  }

  #clearWait(): void {
    this.#wait?.timer.dispose();
    this.#wait = null;
  }

  #runTick(): void {
    this.#clearWait();
    this.#state = "ticking";
    void this.#runAndSettle();
  }

  // The tick starts synchronously; a tick that throws instead of rejecting settles at once.
  async #runAndSettle(): Promise<void> {
    try {
      await this.#tick();
    } catch (error) {
      this.#settled({ cause: error, failed: true });
      return;
    }
    this.#settled({ failed: false });
  }

  #settled(
    outcome:
      | { readonly failed: false }
      | { readonly failed: true; readonly cause: unknown }
  ): void {
    if (this.#state !== "ticking") {
      return;
    }
    const { name, report, retry } = this.#config;
    if (outcome.failed && retry === null) {
      this.#stop({
        cause: outcome.cause,
        policyName: name,
        reason: "tick-failed",
      });
      report(stopReportOf(name, "tick-failed", outcome.cause));
      return;
    }
    this.#failures = outcome.failed ? this.#failures + 1 : 0;
    this.#state = "waiting";
    if (this.#poked) {
      this.#poked = false;
      this.#runTick();
    } else if (outcome.failed && retry !== null) {
      void this.#waitRetry(retry);
    } else {
      this.#fromMs = this.#config.clock.monotonicNow();
      this.#stretch = this.#config.stretch();
      this.#waitInterval();
    }
  }

  #waitInterval(): void {
    this.#clearWait();
    const { activity, clock, intervals } = this.#config;
    const interval = intervals[activity.read()];
    if (interval === null) {
      // Paused while hidden: the next activity change re-times the wait.
      return;
    }
    const remainingMs =
      this.#fromMs + interval * this.#stretch - clock.monotonicNow();
    if (remainingMs <= 0) {
      this.#runTick();
      return;
    }
    this.#wait = {
      kind: "interval",
      timer: clock.schedule(remainingMs, () => this.#runTick()),
    };
  }

  // A retry waits out the retry policy's backoff for this many failures in a row, whatever the activity.
  async #waitRetry(retry: RetryPolicy): Promise<void> {
    const backoff = retry.schedule(this.#failures);
    const wait: Wait = {
      kind: "retry",
      timer: { dispose: () => backoff.dispose() },
    };
    this.#wait = wait;
    try {
      await backoff.elapsed;
    } catch {
      // Disposed: a poke or a stop replaced this wait.
      return;
    }
    if (this.#wait === wait) {
      this.#runTick();
    }
  }
}

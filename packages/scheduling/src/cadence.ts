import { alwaysFocused } from "@/activity";
import type { ActivitySource } from "@/activity";
import { CadenceRun } from "@/cadence-run";
import type { CadenceConfig } from "@/cadence-run";
import { checkDuration, checkPolicyName } from "@/checks";
import { realClock } from "@/clock";
import type { Clock, Disposable } from "@/clock";
import type { RetryPolicy } from "@/retry";
import { warnStopped } from "@/stop-report";
import type { StopReport } from "@/stop-report";

export interface CadenceStopped {
  readonly policyName: string;
  readonly reason: "disposed" | "tick-failed";
  readonly cause?: unknown;
}

export interface CadenceLoop extends Disposable {
  readonly stopped: Promise<CadenceStopped>;
  /** Ticks now while waiting, or once more if the running tick succeeds. */
  readonly poke: () => void;
}

export interface CadencePolicy {
  readonly name: string;
  /** Ticks every interval (counted from when the last tick settled) until disposed or `signal` aborts. */
  readonly start: (
    tick: () => Promise<unknown>,
    signal?: AbortSignal
  ) => CadenceLoop;
}

export interface CadencePolicyOptions {
  readonly name: string;
  readonly clock?: Clock;
  /** Called when a failed tick stops the cadence; defaults to a console warning. */
  readonly report?: (report: StopReport) => void;
  /** The interval while focused. */
  readonly intervalMs: number;
  /** The interval while shown but unfocused: at least `intervalMs` (the default). */
  readonly unfocusedIntervalMs?: number;
  /** The interval while hidden: at least `intervalMs`, or null to pause; defaults to `unfocusedIntervalMs`. */
  readonly hiddenIntervalMs?: number | null;
  /** Retries a failed tick after its backoff; without one, a failed tick stops the cadence. */
  readonly retry?: RetryPolicy;
  /** What the intervals follow; without one the cadence counts as focused. */
  readonly activity?: ActivitySource;
  /** Stretches each wait by a random share of it: up to half (`equal`) or up to all of it (`full`). */
  readonly jitter?: "none" | "equal" | "full";
  readonly random?: () => number;
  /** Tick when started (default true). */
  readonly leading?: boolean;
}

const JITTER_SHARE = { equal: 0.5, full: 1, none: 0 } as const;

/**
 * A named polling loop: it ticks, waits an interval for the window's activity once the tick settles, and ticks
 * again. A change of activity re-times the wait from the same start; a failed tick retries through `retry` or stops
 * the cadence and reports.
 */
export const createCadencePolicy = (
  options: CadencePolicyOptions
): CadencePolicy => {
  const { name } = options;
  checkPolicyName(name);
  checkDuration(options.intervalMs, "intervalMs");
  const positive = (value: number, label: string): number => {
    checkDuration(value, label);
    if (value === 0) {
      throw new RangeError(`${name}: ${label} must be greater than 0`);
    }
    return value;
  };
  const intervalMs = positive(options.intervalMs, "intervalMs");
  const atLeastInterval = (value: number, label: string): number => {
    if (positive(value, label) < intervalMs) {
      throw new RangeError(`${name}: ${label} must be at least intervalMs`);
    }
    return value;
  };
  const unfocusedMs =
    options.unfocusedIntervalMs === undefined
      ? intervalMs
      : atLeastInterval(options.unfocusedIntervalMs, "unfocusedIntervalMs");
  // Undefined follows the unfocused interval; null pauses while hidden.
  const hiddenIntervalOf = (value: number | null | undefined) => {
    if (value === undefined) {
      return unfocusedMs;
    }
    return value === null ? null : atLeastInterval(value, "hiddenIntervalMs");
  };
  const hiddenMs = hiddenIntervalOf(options.hiddenIntervalMs);
  const share = JITTER_SHARE[options.jitter ?? "none"];
  const random = options.random ?? Math.random;
  const config: CadenceConfig = {
    activity: options.activity ?? alwaysFocused,
    clock: options.clock ?? realClock,
    intervals: {
      focused: intervalMs,
      hidden: hiddenMs,
      unfocused: unfocusedMs,
    },
    name,
    report: options.report ?? warnStopped,
    retry: options.retry ?? null,
    stretch: share === 0 ? () => 1 : () => 1 + share * random(),
  };
  return Object.freeze({
    name,
    start: (tick: () => Promise<unknown>, signal?: AbortSignal) =>
      new CadenceRun(config, tick, signal, options.leading ?? true).loop,
  });
};

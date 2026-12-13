import type { RenderEvent, RenderSubject, Unsubscribe } from "@usespice/core";

import { OVER_BUDGET_MEASURE } from "@/brand";
import type { RenderBudgets, RenderSink } from "@/tracing/types";

const noBudgets: RenderBudgets = Object.freeze({});
/** Events kept while sinks are still loading; past this, the oldest are the ones kept. */
const PENDING_LIMIT = 1024;

/** The span of an over-budget render or loading wait, or null for anything else. */
const overBudgetSpan = (event: RenderEvent) => {
  if (event.kind === "render" && event.overBudget) {
    return { duration: event.actualMs, start: event.startMs };
  }
  if (event.kind === "fallback-dismissed" && event.overBudget) {
    return { duration: event.durationMs, start: event.atMs - event.durationMs };
  }
  return null;
};

/** Puts an over-budget render or loading wait on the performance timeline, where browser profilers show it. */
const measureOverBudget = (event: RenderEvent): void => {
  const span = overBudgetSpan(event);
  if (span !== null && typeof performance.measure === "function") {
    performance.measure(`${OVER_BUDGET_MEASURE}${event.budgetId}`, {
      ...span,
      detail: event,
    });
  }
};

/**
 * Where a runtime's views report renders: the app's sinks, a session's sinks once they load, and devtools
 * watchers. With none of those and no budgets, views ask `active` first and build nothing.
 */
export class RenderRecorder {
  readonly budgets: RenderBudgets;
  readonly tileCommit: RenderSink["tileCommit"];
  readonly #sinks = new Set<(event: RenderEvent) => void>();
  readonly #measures: boolean;
  /** When the runtime was made: what `first-presented` measures from. */
  readonly #startMs = performance.now();
  #pending: RenderEvent[] | null = null;
  #fallbacks = 0;
  #presented = false;

  constructor(
    budgets: RenderBudgets = noBudgets,
    tileCommit?: RenderSink["tileCommit"]
  ) {
    this.tileCommit = tileCommit;
    this.budgets = budgets;
    this.#measures = Object.keys(budgets).length > 0;
  }

  /** Whether the first workspace view (or home) has committed yet; only that first one is reported. */
  get presented(): boolean {
    return this.#presented;
  }

  get active(): boolean {
    return this.#measures || this.#sinks.size > 0 || this.#pending !== null;
  }

  add(record: (event: RenderEvent) => void): Unsubscribe {
    this.#sinks.add(record);
    return () => {
      this.#sinks.delete(record);
    };
  }

  /**
   * Holds events until `loading` gives the sink, then hands them over; a load that gives no sink, or fails, drops
   * them (its failure is the loader's to report).
   */
  async addLater(loading: Promise<RenderSink | null>): Promise<void> {
    this.#pending = [];
    let sink: RenderSink | null = null;
    try {
      sink = await loading;
    } catch {
      // `app.tracing` rejects with it.
    }
    const pending = this.#pending ?? [];
    this.#pending = null;
    if (sink !== null) {
      const loaded = sink;
      for (const event of pending) {
        loaded.record(event);
      }
      this.add((event) => loaded.record(event));
    }
  }

  render(
    subject: RenderSubject,
    phase: "mount" | "update" | "nested-update",
    startMs: number,
    actualMs: number,
    baseMs: number
  ): void {
    const budgetMs = this.#budgetOf(subject.budgetId);
    this.#emit({
      ...subject,
      actualMs,
      baseMs,
      budgetMs,
      kind: "render",
      overBudget: budgetMs !== null && actualMs > budgetMs,
      phase,
      startMs,
    });
  }

  /** A loading fallback appeared; returns the id its dismissal reports under. */
  fallbackShown(subject: RenderSubject, atMs: number): number {
    this.#fallbacks += 1;
    const id = this.#fallbacks;
    this.#emit({ ...subject, atMs, id, kind: "fallback-shown" });
    return id;
  }

  fallbackDismissed(
    subject: RenderSubject,
    id: number,
    shownAtMs: number,
    atMs: number
  ): void {
    const budgetMs = this.#budgetOf(subject.budgetId);
    const durationMs = atMs - shownAtMs;
    this.#emit({
      ...subject,
      atMs,
      budgetMs,
      durationMs,
      id,
      kind: "fallback-dismissed",
      overBudget: budgetMs !== null && durationMs > budgetMs,
    });
  }

  presentedFirst(subject: RenderSubject, atMs: number): void {
    if (this.#presented) {
      return;
    }
    this.#presented = true;
    if (this.active) {
      this.#emit({
        ...subject,
        atMs,
        kind: "first-presented",
        startMs: this.#startMs,
      });
    }
  }

  viewDismissed(subject: RenderSubject, atMs: number): void {
    this.#emit({ ...subject, atMs, kind: "view-dismissed" });
  }

  #budgetOf(budgetId: string): number | null {
    return Object.hasOwn(this.budgets, budgetId)
      ? (this.budgets[budgetId] ?? null)
      : null;
  }

  // Runs inside React's commit: a throwing sink is reported, never allowed to break the render.
  #emit(event: RenderEvent): void {
    if (this.#measures) {
      measureOverBudget(event);
    }
    if (this.#pending !== null && this.#pending.length < PENDING_LIMIT) {
      this.#pending.push(event);
    }
    for (const record of this.#sinks) {
      try {
        record(event);
      } catch (error) {
        reportError(error);
      }
    }
  }
}

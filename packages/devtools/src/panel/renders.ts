// What the Renders page shows for one app: timings folded per entrypoint, the fallbacks still up, and the latest
// budget overruns. Folding happens as batches arrive, so the page never re-reads raw events.
import type { RenderEvent, RenderSubject } from "@orni/core";

type FallbackShown = Extract<RenderEvent, { readonly kind: "fallback-shown" }>;

export interface Timing {
  readonly count: number;
  readonly totalMs: number;
  readonly maxMs: number;
  readonly lastMs: number;
  /** How many went over their budget. */
  readonly over: number;
}

export interface EntrypointRenders {
  readonly entrypoint: string;
  readonly budgetId: string;
  /** The slot it last rendered in. */
  readonly slot: string;
  /** The budget the app last reported for it. */
  readonly budgetMs: number | null;
  readonly renders: Timing | null;
  readonly fallbacks: Timing | null;
}

export interface Overrun {
  /** Ordinal across the app, for stable keys. */
  readonly seq: number;
  readonly kind: "render" | "fallback";
  readonly entrypoint: string;
  readonly link: string | null;
  /** The render phase, or `fallback`. */
  readonly phase: string;
  readonly ms: number;
  readonly budgetMs: number | null;
  /** When it started (a render) or went up (a fallback), on the app's clock. */
  readonly atMs: number;
}

export interface AppRenders {
  readonly entrypoints: ReadonlyMap<string, EntrypointRenders>;
  /** Fallbacks shown and not dismissed yet, by the app's fallback id. */
  readonly showing: ReadonlyMap<number, FallbackShown>;
  /** Newest first, at most `maxOverruns`. */
  readonly overruns: readonly Overrun[];
  readonly seq: number;
}

export const maxOverruns = 50;

export const emptyRenders: AppRenders = {
  entrypoints: new Map(),
  overruns: [],
  seq: 0,
  showing: new Map(),
};

const timed = (
  timing: Timing | null,
  ms: number,
  overBudget: boolean
): Timing => ({
  count: (timing?.count ?? 0) + 1,
  lastMs: ms,
  maxMs: Math.max(timing?.maxMs ?? 0, ms),
  over: (timing?.over ?? 0) + (overBudget ? 1 : 0),
  totalMs: (timing?.totalMs ?? 0) + ms,
});

const entrypointOf = (
  entrypoints: ReadonlyMap<string, EntrypointRenders>,
  subject: RenderSubject
): EntrypointRenders =>
  entrypoints.get(subject.entrypoint) ?? {
    budgetId: subject.budgetId,
    budgetMs: null,
    entrypoint: subject.entrypoint,
    fallbacks: null,
    renders: null,
    slot: subject.slot,
  };

/** Folds a batch into what the page shows. */
export const withRenderEvents = (
  previous: AppRenders,
  events: readonly RenderEvent[]
): AppRenders => {
  const entrypoints = new Map(previous.entrypoints);
  const showing = new Map(previous.showing);
  const overruns: Overrun[] = [];
  let { seq } = previous;
  const overrun = (fields: Omit<Overrun, "seq">) => {
    seq += 1;
    overruns.push({ ...fields, seq });
  };
  for (const event of events) {
    switch (event.kind) {
      case "render": {
        const entry = entrypointOf(entrypoints, event);
        entrypoints.set(event.entrypoint, {
          ...entry,
          budgetId: event.budgetId,
          budgetMs: event.budgetMs,
          renders: timed(entry.renders, event.actualMs, event.overBudget),
          slot: event.slot,
        });
        if (event.overBudget) {
          overrun({
            atMs: event.startMs,
            budgetMs: event.budgetMs,
            entrypoint: event.entrypoint,
            kind: "render",
            link: event.link,
            ms: event.actualMs,
            phase: event.phase,
          });
        }
        break;
      }
      case "fallback-shown": {
        showing.set(event.id, event);
        // List the entrypoint while its first fallback is still up.
        entrypoints.set(event.entrypoint, entrypointOf(entrypoints, event));
        break;
      }
      default: {
        // Counted even when it went up before watching started: the dismissal carries its own timing.
        showing.delete(event.id);
        const entry = entrypointOf(entrypoints, event);
        entrypoints.set(event.entrypoint, {
          ...entry,
          budgetMs: event.budgetMs ?? entry.budgetMs,
          fallbacks: timed(entry.fallbacks, event.durationMs, event.overBudget),
        });
        if (event.overBudget) {
          overrun({
            atMs: event.atMs - event.durationMs,
            budgetMs: event.budgetMs,
            entrypoint: event.entrypoint,
            kind: "fallback",
            link: event.link,
            ms: event.durationMs,
            phase: "fallback",
          });
        }
      }
    }
  }
  return {
    entrypoints,
    overruns: [...overruns.toReversed(), ...previous.overruns].slice(
      0,
      maxOverruns
    ),
    seq,
    showing,
  };
};

/** Over-budget renders and fallbacks across an app. */
export const countOverruns = (renders: AppRenders): number => {
  let over = 0;
  for (const entry of renders.entrypoints.values()) {
    over += (entry.renders?.over ?? 0) + (entry.fallbacks?.over ?? 0);
  }
  return over;
};

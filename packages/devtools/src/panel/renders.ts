// What the Renders page shows for one app: timings folded per view boundary (a view, a layout, a tile tab or home),
// the fallbacks still up, and the latest budget overruns. Folding happens as batches arrive, so the page never
// re-reads raw events.
import type { RenderEvent, RenderSubject } from "@usespice/core";

type FallbackShown = Extract<RenderEvent, { readonly kind: "fallback-shown" }>;

export interface Timing {
  readonly count: number;
  readonly totalMs: number;
  readonly maxMs: number;
  readonly lastMs: number;
  /** How many went over their budget. */
  readonly over: number;
}

export interface BoundaryRenders {
  /** The entrypoint id, `layout:<id>`, `<id>#<tab location>` or `home`. */
  readonly boundary: string;
  readonly budgetId: string;
  /** The slot it last rendered in. */
  readonly slot: string;
  /** The budget the app last reported for it. */
  readonly budgetMs: number | null;
  readonly renders: Timing | null;
  readonly fallbacks: Timing | null;
  /** False once the view unmounted or its `<Activity>` hid it, until it renders again. */
  readonly shown: boolean;
}

export interface Overrun {
  /** Ordinal across the app, for stable keys. */
  readonly seq: number;
  readonly kind: "render" | "fallback";
  readonly boundary: string;
  readonly link: string | null;
  /** The render phase, or `fallback`. */
  readonly phase: string;
  readonly ms: number;
  readonly budgetMs: number | null;
  /** When it started (a render) or went up (a fallback), on the app's clock. */
  readonly atMs: number;
}

export interface AppRenders {
  readonly boundaries: ReadonlyMap<string, BoundaryRenders>;
  /** Fallbacks shown and not dismissed yet, by the app's fallback id. */
  readonly showing: ReadonlyMap<number, FallbackShown>;
  /** Newest first, at most `maxOverruns`. */
  readonly overruns: readonly Overrun[];
  /** How long after the app was created its first view committed, when a panel was watching then. */
  readonly firstPresentedMs: number | null;
  readonly seq: number;
}

export const maxOverruns = 50;

export const emptyRenders: AppRenders = {
  boundaries: new Map(),
  firstPresentedMs: null,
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

const boundaryOf = (
  boundaries: ReadonlyMap<string, BoundaryRenders>,
  subject: RenderSubject
): BoundaryRenders =>
  boundaries.get(subject.boundary) ?? {
    boundary: subject.boundary,
    budgetId: subject.budgetId,
    budgetMs: null,
    fallbacks: null,
    renders: null,
    shown: true,
    slot: subject.slot,
  };

/** Folds a batch into what the page shows. */
export const withRenderEvents = (
  previous: AppRenders,
  events: readonly RenderEvent[]
): AppRenders => {
  const boundaries = new Map(previous.boundaries);
  const showing = new Map(previous.showing);
  const overruns: Overrun[] = [];
  let { firstPresentedMs, seq } = previous;
  const overrun = (fields: Omit<Overrun, "seq">) => {
    seq += 1;
    overruns.push({ ...fields, seq });
  };
  for (const event of events) {
    const entry = boundaryOf(boundaries, event);
    switch (event.kind) {
      case "render": {
        boundaries.set(event.boundary, {
          ...entry,
          budgetId: event.budgetId,
          budgetMs: event.budgetMs,
          renders: timed(entry.renders, event.actualMs, event.overBudget),
          shown: true,
          slot: event.slot,
        });
        if (event.overBudget) {
          overrun({
            atMs: event.startMs,
            boundary: event.boundary,
            budgetMs: event.budgetMs,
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
        // Listed while its first fallback is still up.
        boundaries.set(event.boundary, { ...entry, shown: true });
        break;
      }
      case "fallback-dismissed": {
        // Counted even when it went up before watching started: the dismissal carries its own timing.
        showing.delete(event.id);
        boundaries.set(event.boundary, {
          ...entry,
          budgetMs: event.budgetMs ?? entry.budgetMs,
          fallbacks: timed(entry.fallbacks, event.durationMs, event.overBudget),
        });
        if (event.overBudget) {
          overrun({
            atMs: event.atMs - event.durationMs,
            boundary: event.boundary,
            budgetMs: event.budgetMs,
            kind: "fallback",
            link: event.link,
            ms: event.durationMs,
            phase: "fallback",
          });
        }
        break;
      }
      case "first-presented": {
        firstPresentedMs = event.atMs - event.startMs;
        break;
      }
      default: {
        // A view that went away: dim its row, but never list a view only for leaving.
        if (boundaries.has(event.boundary)) {
          boundaries.set(event.boundary, { ...entry, shown: false });
        }
      }
    }
  }
  return {
    boundaries,
    firstPresentedMs,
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
  for (const entry of renders.boundaries.values()) {
    over += (entry.renders?.over ?? 0) + (entry.fallbacks?.over ?? 0);
  }
  return over;
};

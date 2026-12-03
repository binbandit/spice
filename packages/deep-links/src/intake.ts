import type { DeepLinkRejection } from "@/types";

/** What intake needs from a surface: its schemes (to pick links out of argv) and its parser. */
export interface IntakeSurface<
  Parsed extends { readonly canonicalUrl: string },
> {
  readonly schemes: readonly string[];
  readonly parse: (
    raw: unknown
  ) =>
    | { readonly ok: true; readonly parsed: Parsed }
    | { readonly ok: false; readonly reason: DeepLinkRejection };
}

/** Rejected or dropped links are reported, never thrown: intake sits on an untrusted edge (argv, OS open-url). */
export interface IntakeHandlers<Parsed, Source> {
  readonly dispatch: (parsed: Parsed) => void;
  /** Called when a link is accepted after a quiet period (nothing accepted within the dedupe window). */
  readonly focus: () => void;
  readonly onRejected: (reason: DeepLinkRejection, source: Source) => void;
  readonly onDropped: (
    reason: "duplicate" | "queue-full" | "rate-limited",
    source: Source
  ) => void;
  readonly clock?: { readonly monotonicNow: () => number };
}

export interface DeepLinkIntake<Source> {
  /** Parses one candidate URL; true when it was accepted (dispatched or queued). */
  readonly handleCandidate: (raw: string, source: Source) => boolean;
  /** Handles every argument that starts with one of the surface's schemes; true when any was accepted. */
  readonly handleArgv: (argv: readonly string[], source: Source) => boolean;
  /** Dispatches the queued links in arrival order, and later ones immediately. */
  readonly markRendererReady: () => void;
  /** Queues links again (a reload); forgets recent links that are no longer queued. */
  readonly markRendererNotReady: () => void;
  readonly hasPendingActivation: () => boolean;
}

/** Links with the same canonical URL within this window are duplicates; accepted links also count for the rate. */
const WINDOW_MS = 2000;
/** The queue size before the renderer is ready, and the links accepted per window after. */
const CAPACITY = 16;

const realClock = { monotonicNow: () => performance.now() };

/** The main-process side of deep links: parse, dedupe, queue until the renderer is ready, rate-limit, focus. */
export const createDeepLinkIntake = <
  Parsed extends { readonly canonicalUrl: string },
  Source = unknown,
>(
  surface: IntakeSurface<Parsed>,
  handlers: IntakeHandlers<Parsed, Source>
): DeepLinkIntake<Source> => {
  const clock = handlers.clock ?? realClock;
  const queued: Parsed[] = [];
  const recent = new Map<string, number>();
  const prefixes = surface.schemes.map((scheme) => `${scheme}:`);
  let ready = false;

  const handleCandidate = (raw: string, source: Source): boolean => {
    const result = surface.parse(raw);
    if (!result.ok) {
      handlers.onRejected(result.reason, source);
      return false;
    }
    const { parsed } = result;
    const now = clock.monotonicNow();
    for (const [url, acceptedAt] of recent) {
      if (now - acceptedAt > WINDOW_MS) {
        recent.delete(url);
      }
    }
    if (
      recent.has(parsed.canonicalUrl) ||
      queued.some((link) => link.canonicalUrl === parsed.canonicalUrl)
    ) {
      handlers.onDropped("duplicate", source);
      return false;
    }
    if (!ready && queued.length >= CAPACITY) {
      handlers.onDropped("queue-full", source);
      return false;
    }
    if (ready && recent.size >= CAPACITY) {
      handlers.onDropped("rate-limited", source);
      return false;
    }
    if (recent.size === 0) {
      handlers.focus();
    }
    recent.set(parsed.canonicalUrl, now);
    if (ready) {
      handlers.dispatch(parsed);
    } else {
      queued.push(parsed);
    }
    return true;
  };

  return Object.freeze({
    handleArgv: (argv: readonly string[], source: Source) => {
      let accepted = false;
      for (const candidate of argv) {
        const lower = candidate.toLowerCase();
        if (
          prefixes.some((prefix) => lower.startsWith(prefix)) &&
          handleCandidate(candidate, source)
        ) {
          accepted = true;
        }
      }
      return accepted;
    },
    handleCandidate,
    hasPendingActivation: () => queued.length > 0,
    markRendererNotReady: () => {
      ready = false;
      for (const url of recent.keys()) {
        if (!queued.some((link) => link.canonicalUrl === url)) {
          recent.delete(url);
        }
      }
    },
    markRendererReady: () => {
      ready = true;
      for (
        let next = queued.shift();
        next !== undefined;
        next = queued.shift()
      ) {
        handlers.dispatch(next);
      }
    },
  });
};

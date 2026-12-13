import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import { linksOf } from "@/state/committed";
import type { Committed } from "@/state/committed";

export interface LeaveGuard {
  readonly active: boolean;
  /** Asked before the guarded view goes away; false (or a throw) keeps it. The signal aborts when superseded. */
  readonly confirm: (signal: AbortSignal) => boolean | Promise<boolean>;
}

/** What a guard protects: a slot's view, or a tile (inside whatever encloses it). */
export type GuardScope =
  | { readonly kind: "slot"; readonly surface: string; readonly link: Link }
  | {
      readonly kind: "tile";
      readonly link: Link;
      readonly within: GuardScope | null;
    };

/** What a navigation would take away: slot contents before and after, and the tabs it closes or hides. */
export interface Departure {
  readonly before: Readonly<Record<string, Committed>>;
  readonly after: Readonly<Record<string, Committed>>;
  readonly tabs: readonly Link[];
}

interface Registered {
  readonly scope: GuardScope;
  /** The guard as last committed by its component. */
  readonly read: () => LeaveGuard;
}

export type Confirmations = Set<Registered>;

const textsOf = (links: readonly Link[]): Set<string | null> =>
  new Set(links.map((link) => locationText(link)));

const departs = (scope: GuardScope, departure: Departure): boolean => {
  if (scope.kind === "tile") {
    const text = locationText(scope.link);
    return (
      departure.tabs.some((tab) => locationText(tab) === text) ||
      (scope.within !== null && departs(scope.within, departure))
    );
  }
  const text = locationText(scope.link);
  const before = textsOf(linksOf(departure.before[scope.surface] ?? null));
  const after = textsOf(linksOf(departure.after[scope.surface] ?? null));
  return before.has(text) && !after.has(text);
};

const confirmed = async (
  guard: LeaveGuard,
  signal: AbortSignal
): Promise<boolean> => {
  try {
    return (await guard.confirm(signal)) && !signal.aborted;
  } catch {
    // A confirm that throws vetoes: losing the user's work on a bug is the worse failure.
    return false;
  }
};

/** The mounted leave guards, asked in mount order. */
export class LeaveGuards {
  readonly #guards = new Set<Registered>();

  register(scope: GuardScope, read: () => LeaveGuard): () => void {
    const registered: Registered = { read, scope };
    this.#guards.add(registered);
    return () => {
      this.#guards.delete(registered);
    };
  }

  /**
   * Asks every active guard the departure removes, one at a time; the first veto (or the signal aborting) stops
   * the rest. After all agree, the departure is computed again and guards it newly removes are asked too.
   */
  async allow(
    departure: () => Departure,
    signal: AbortSignal,
    asked: Confirmations = new Set()
  ): Promise<boolean> {
    for (;;) {
      const current = departure();
      const asking = [...this.#guards].filter(
        (guard) =>
          !asked.has(guard) &&
          guard.read().active &&
          departs(guard.scope, current)
      );
      if (asking.length === 0) {
        return !signal.aborted;
      }
      for (const guard of asking) {
        asked.add(guard);
        // oxlint-disable-next-line eslint/no-await-in-loop -- guards are asked one at a time, in order
        if (signal.aborted || !(await confirmed(guard.read(), signal))) {
          return false;
        }
      }
    }
  }

  /** Whether any guard would ask (most navigations skip the async path entirely). */
  wouldAsk(departure: Departure): boolean {
    return [...this.#guards].some(
      (guard) => guard.read().active && departs(guard.scope, departure)
    );
  }
}

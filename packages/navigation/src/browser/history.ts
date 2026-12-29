import { newRun, sameSpot, spotIn, stateAt } from "@/browser/spot";
import type { Spot } from "@/browser/spot";
import type { Surfaces } from "@/catalog/surfaces";
import { detach } from "@/detach";
import { sameLink } from "@/links/link";
import type { Link } from "@/links/link";
import type { NavOutcome } from "@/runtime/context";
import { internalsOf } from "@/runtime/internals";
import type { NavigationRuntime } from "@/runtime/runtime";
import { topOf } from "@/state/committed";
import { entryCommitted, HISTORY_LIMIT } from "@/state/history";
import type { HistoryEntry } from "@/state/types";

/** The part of `window` the adapter uses; tests and non-DOM hosts pass their own. */
export interface BrowserWindow {
  readonly location: {
    readonly pathname: string;
    readonly search: string;
    readonly hash: string;
  };
  readonly history: {
    readonly state: unknown;
    readonly pushState: (state: unknown, unused: string, url: string) => void;
    readonly replaceState: (
      state: unknown,
      unused: string,
      url: string
    ) => void;
    readonly go: (delta: number) => void;
  };
  readonly addEventListener: (
    type: "popstate",
    listener: (event: { readonly state: unknown }) => void
  ) => void;
  readonly removeEventListener: (
    type: "popstate",
    listener: (event: { readonly state: unknown }) => void
  ) => void;
}

export interface BrowserHistoryOptions {
  /** The URL a link shows as (app-relative, `/chat/7`); null keeps the URL as it is. */
  readonly toUrl: (link: Link) => string | null;
  /** The link a URL opens (the same app-relative form); null for URLs the app does not route. */
  readonly fromUrl: (url: string) => Link | null;
  /** The slot whose link the URL names (default `workspace`). */
  readonly slot?: string;
  /** The URL while that slot shows nothing (default `/`). */
  readonly home?: string;
  readonly window?: BrowserWindow;
}

/** The one browser entry that stands for a runtime entry, with that entry and the URL as last written there. */
interface Place extends Spot {
  readonly entry: HistoryEntry;
  readonly url: string;
}

/** Places by the key of their runtime entry. They belong to the runtime: connecting it again finds them. */
const placesOf = new WeakMap<object, Map<string, Place>>();

/** How long the browser has to be still before the adapter moves it again after a press raced its own move. */
const RACE_QUIET_MS = 100;

/**
 * Gives a web app real URLs: the runtime's history is mirrored to `window.history` (a new entry pushes, a
 * rewritten one replaces, a move to an existing one goes there), popstate drives back, forward and restore, the
 * current URL opens at connect, and `<Link>` renders `toUrl` hrefs. Opt-in: nothing of this runs unless called.
 * Returns the disconnect.
 */
export const connectBrowserHistory = <S extends Surfaces>(
  runtime: NavigationRuntime<S>,
  options: BrowserHistoryOptions
): (() => void) => {
  const host: BrowserWindow = options.window ?? window;
  const { history, location } = host;
  const slot = options.slot ?? "workspace";
  const home = options.home ?? "/";
  const { store } = runtime;
  const internals = internalsOf(runtime);
  const { clock, visits } = internals;
  const currentUrl = () =>
    `${location.pathname}${location.search}${location.hash}`;
  const urlOf = (entry: HistoryEntry): string => {
    const shown = topOf(entryCommitted(entry, slot));
    return shown === null ? home : (options.toUrl(shown) ?? currentUrl());
  };

  const places = placesOf.get(runtime) ?? new Map<string, Place>();
  placesOf.set(runtime, places);
  /** The spot the browser is on. */
  let at: Spot;
  /** The adapter's own `history.go`, until its popstate. */
  let flight: { readonly to: Place; readonly delta: number } | null = null;
  /** Runs out once the browser is still after a press of the user's landed during a flight. */
  let race: ReturnType<typeof clock.schedule> | null = null;
  /** The navigation the browser's last move asked for. While it is pending, the browser is ahead of the runtime. */
  let request: AbortController | null = null;
  let connected = true;

  /** The place of a runtime entry the browser can go to from here. */
  const placeOf = (entry: HistoryEntry | undefined): Place | null => {
    const place = entry === undefined ? undefined : places.get(entry.key);
    return place?.run === at.run ? place : null;
  };

  /** The index of the current entry, or of the newest before it, that has a place to go to; -1 when none has. */
  const baseIndex = (): number => {
    const { entries, index } = store.getCanonicalSnapshot().history;
    return entries.findLastIndex(
      (entry, i) => i <= index && placeOf(entry) !== null
    );
  };

  const currentEntry = (): HistoryEntry | undefined => {
    const { entries, index } = store.getCanonicalSnapshot().history;
    return entries[index];
  };

  /** The spot recorded in the entry the browser is on; one without starts a run. */
  const spotHere = (): Spot => {
    const recorded = spotIn(history.state);
    if (recorded !== null) {
      return recorded;
    }
    const spot = newRun();
    history.replaceState(stateAt(spot), "", currentUrl());
    return spot;
  };

  /** Makes the browser entry at hand the place of `entry`. */
  const stand = (entry: HistoryEntry, url = urlOf(entry)) => {
    if (url !== currentUrl()) {
      history.replaceState(stateAt(at), "", url);
    }
    for (const [key, place] of places) {
      if (sameSpot(place, at)) {
        places.delete(key);
      }
    }
    places.set(entry.key, { ...at, entry, url });
  };

  const push = (entry: HistoryEntry) => {
    const url = urlOf(entry);
    const next = { position: at.position + 1, run: at.run };
    history.pushState(stateAt(next), "", url);
    at = next;
    for (const [key, { position, run }] of places) {
      // What was ahead is gone, and past its limit the browser drops its oldest entries.
      if (
        run === at.run &&
        (position >= at.position || position <= at.position - HISTORY_LIMIT)
      ) {
        places.delete(key);
      }
    }
    places.set(entry.key, { ...at, entry, url });
  };

  /** Whether the browser is at `place`; else it goes there, and `follow` carries on when it arrives. */
  const reach = (place: Place): boolean => {
    const delta = place.position - at.position;
    if (delta !== 0) {
      flight = { delta, to: place };
      history.go(delta);
    }
    return delta === 0;
  };

  /**
   * Brings the browser in line with the runtime's history, whatever became of either meanwhile: rewrites the entries
   * that changed, pushes the missing ones and ends on the current one.
   */
  const follow = () => {
    const { entries, index } = store.getCanonicalSnapshot().history;
    const current = entries[index];
    if (
      !connected ||
      flight !== null ||
      request !== null ||
      current === undefined
    ) {
      return;
    }
    if (baseIndex() === -1) {
      // All it holds is newer. The oldest makes way: going further back could leave the app.
      const [oldest] = entries
        .flatMap((entry) => placeOf(entry) ?? [])
        .toSorted((a, b) => a.position - b.position);
      if (oldest !== undefined && !reach(oldest)) {
        return;
      }
      stand(current);
    }
    for (const entry of entries) {
      const place = placeOf(entry);
      if (
        place !== null &&
        place.entry !== entry &&
        urlOf(place.entry) !== urlOf(entry)
      ) {
        if (!reach(place)) {
          return;
        }
        stand(entry);
      }
    }
    // Both the way up to the current entry and what is ahead of it, for the browser's forward.
    const base = baseIndex();
    const missing = entries.findIndex(
      (entry, i) => i > base && placeOf(entry) === null
    );
    const before = placeOf(entries[missing - 1]);
    if (before !== null) {
      if (!reach(before)) {
        return;
      }
      for (const entry of entries.slice(missing)) {
        push(entry);
      }
    }
    const place = placeOf(current);
    if (place === null) {
      // The pushes dropped it: after a jump, places can be in another order than the runtime's entries.
      follow();
    } else if (reach(place) && place.url !== currentUrl()) {
      stand(current);
    }
  };

  /**
   * Shows the screen of the entry the browser is on: the runtime entry it stands for (`known`), else its URL's, in
   * place of the current entry. Until that settles the browser entry stays as it is, and so it does when the
   * navigation is superseded or refused: the browser then returns to the entry on screen.
   */
  const visit = (known?: HistoryEntry) => {
    const from = currentEntry();
    if (from === undefined) {
      return;
    }
    const url = currentUrl();
    const link = known === undefined ? options.fromUrl(url) : null;
    const routed = link !== null || url === home;
    const asked = new AbortController();
    const navigate = async (): Promise<NavOutcome> => {
      if (link !== null) {
        return await visits.open(link, asked);
      }
      return known === undefined && routed
        ? await visits.close(slot, asked)
        : // A URL the app does not route changes nothing but what was pending.
          await visits.goTo((known ?? from).key, asked);
    };
    const settle = (outcome: NavOutcome | "superseded") => {
      const current = currentEntry();
      if (request !== asked || current === undefined) {
        return;
      }
      request = null;
      const stays =
        outcome === "presented"
          ? current.key === from.key
          : baseIndex() === -1 ||
            // Always returning from an entry that cannot open would make it a wall.
            (outcome === "dropped" && link !== null && !visits.canOpen(link));
      if (known === undefined && stays) {
        stand(current, routed ? urlOf(current) : url);
      }
      follow();
    };
    request = asked;
    asked.signal.addEventListener("abort", () => settle("superseded"));
    detach(navigate().then(settle, () => settle("dropped")));
  };

  /** The user moved the browser: shows the screen of the entry it is on now. */
  const arrive = () => {
    at = spotHere();
    const { entries } = store.getCanonicalSnapshot().history;
    visit(entries.find((entry) => placeOf(entry)?.position === at.position));
  };

  const onPopState = () => {
    if (flight === null) {
      arrive();
      return;
    }
    const { delta, to } = flight;
    const spot = spotIn(history.state);
    // Other code can have replaced the state of an entry; its URL tells then.
    const landed = spot === null ? currentUrl() === to.url : sameSpot(spot, to);
    if (landed && race === null) {
      at = to;
      flight = null;
      follow();
      return;
    }
    // A press of the user's got in between. Browsers differ in what becomes of the adapter's own move then: it still
    // lands, as far from there, or never does. So the adapter keeps still until nothing can be on its way any more.
    const own = { position: at.position + delta, run: at.run };
    if (landed) {
      at = to;
    } else if (spot === null) {
      // An entry from before the app: how far before it, only the adapter's own move tells.
      at = at.position >= 0 && own.position < 0 ? own : newRun();
    } else {
      at = spot;
    }
    if (sameSpot(at, own)) {
      flight = { delta: 0, to };
    }
    race?.dispose();
    race = clock.schedule(RACE_QUIET_MS, () => {
      race = null;
      flight = null;
      if (baseIndex() === -1) {
        // Only the press leads here, so it counts.
        arrive();
      } else {
        follow();
      }
    });
  };

  internals.urls.current = { fromUrl: options.fromUrl, toUrl: options.toUrl };
  at = spotHere();
  const stopFollowing = store.subscribe(follow);
  host.addEventListener("popstate", onPopState);
  const current = currentEntry();
  const opened = options.fromUrl(currentUrl());
  if (
    opened !== null &&
    !sameLink(
      opened,
      topOf(store.getCanonicalSnapshot().surfaces[slot]?.committed ?? null)
    )
  ) {
    visit();
  } else if (current !== undefined) {
    stand(current, currentUrl() === home ? urlOf(current) : currentUrl());
  }

  return () => {
    connected = false;
    request = null;
    race?.dispose();
    stopFollowing();
    host.removeEventListener("popstate", onPopState);
    if (internals.urls.current?.toUrl === options.toUrl) {
      internals.urls.current = null;
    }
  };
};

export { preloadGroups } from "@/browser/preload";
export type { PreloadOptions } from "@/browser/preload";
export type { PreloadGroups } from "@/vite/preload";

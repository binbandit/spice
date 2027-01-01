import { BRAND } from "@/brand";
import type { Surfaces } from "@/catalog/surfaces";
import { detach } from "@/detach";
import { sameLink } from "@/links/link";
import type { Link } from "@/links/link";
import { internalsOf } from "@/runtime/internals";
import type { NavigationRuntime } from "@/runtime/runtime";
import { topOf } from "@/state/committed";
import type { CanonicalState } from "@/state/types";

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

/** Where a browser history entry records the runtime entry it stands for. */
const ENTRY_KEY = `${BRAND}.entry`;

const entryKeyOf = (state: unknown): string | null => {
  if (typeof state !== "object" || state === null || !(ENTRY_KEY in state)) {
    return null;
  }
  const key: unknown = Reflect.get(state, ENTRY_KEY);
  return typeof key === "string" ? key : null;
};

const tagged = (key: string) => ({ [ENTRY_KEY]: key });

const currentEntry = (state: CanonicalState) =>
  state.history.entries[state.history.index] ?? null;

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
  const currentUrl = () =>
    `${location.pathname}${location.search}${location.hash}`;
  const urlOf = (state: CanonicalState): string => {
    const shown = topOf(state.surfaces[slot]?.committed ?? null);
    return shown === null ? home : (options.toUrl(shown) ?? currentUrl());
  };

  // The runtime entries the browser history holds, in order, and where it stands among them.
  let mirrored: readonly string[] = [];
  let at = -1;
  // A popstate the adapter caused itself (`history.go` to follow a runtime move); it only re-syncs the URL.
  let ownPops = 0;
  // The entry a popstate asked the runtime for, and its place in `mirrored`: the browser is there already.
  let requested: { readonly at: number; readonly key: string } | null = null;

  const remember = (state: CanonicalState) => {
    mirrored = state.history.entries.map((entry) => entry.key);
    at = state.history.index;
  };

  const follow = (state: CanonicalState) => {
    const entry = currentEntry(state);
    if (entry === null) {
      return;
    }
    const url = urlOf(state);
    const previousKey = mirrored[at];
    if (entry.key === previousKey || entry.key === requested?.key) {
      requested = null;
      if (url !== currentUrl() || entryKeyOf(history.state) !== entry.key) {
        history.replaceState(tagged(entry.key), "", url);
      }
    } else if (mirrored.includes(entry.key)) {
      // The runtime moved to an entry the browser holds (actions.back, goTo): the browser follows.
      const from = requested?.at ?? at;
      requested = null;
      ownPops += 1;
      history.go(mirrored.indexOf(entry.key) - from);
    } else {
      history.pushState(tagged(entry.key), "", url);
    }
    remember(state);
  };

  const syncUrl = () => {
    const state = store.getCanonicalSnapshot();
    const entry = currentEntry(state);
    if (entry !== null) {
      history.replaceState(tagged(entry.key), "", urlOf(state));
    }
  };

  const onPopState = (event: { readonly state: unknown }) => {
    if (ownPops > 0) {
      ownPops -= 1;
      syncUrl();
      return;
    }
    const key = entryKeyOf(event.state);
    const known = key === null ? -1 : mirrored.indexOf(key);
    if (key !== null && known !== -1) {
      requested = { at: known, key };
      detach(restoreOrStay(key, known));
      return;
    }
    requested = null;
    // An entry the runtime no longer has (dropped from its history, or from before connecting): open its URL.
    const link = options.fromUrl(currentUrl());
    if (link !== null) {
      detach(openOrStay(link));
    }
  };

  /** Opens the URL the browser moved to; when it cannot open or its tileset is gone, the URL goes back to what is shown. */
  const openOrStay = async (link: Link) => {
    if ((await internals.openUrl(link)) === "dropped") {
      syncUrl();
    }
  };

  /** Goes to the entry the browser moved to; when a leave guard vetoes, the browser goes back where it was. */
  const restoreOrStay = async (key: string, browserAt: number) => {
    const outcome = await runtime.actions.goTo(key);
    if (outcome === "dropped" && requested?.key === key) {
      requested = null;
      if (at !== browserAt) {
        ownPops += 1;
        history.go(at - browserAt);
      }
    }
  };

  internals.urls.current = { fromUrl: options.fromUrl, toUrl: options.toUrl };
  const boot = store.getCanonicalSnapshot();
  const bootEntry = currentEntry(boot);
  remember(boot);
  if (bootEntry !== null) {
    history.replaceState(tagged(bootEntry.key), "", currentUrl());
  }
  const stopFollowing = store.subscribe((event, state) => {
    // Back can cancel a pending open before the requested entry commits. Keep its URL and key intact.
    if (event.kind === "default" && event.command.kind === "cancel-pending") {
      return;
    }
    follow(state);
  });
  host.addEventListener("popstate", onPopState);
  const opened = options.fromUrl(currentUrl());
  if (
    opened !== null &&
    !sameLink(opened, topOf(boot.surfaces[slot]?.committed ?? null))
  ) {
    detach(openOrStay(opened));
  }

  return () => {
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

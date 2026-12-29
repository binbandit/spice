import { BRAND } from "@/brand";
import type { Surfaces } from "@/catalog/surfaces";
import { detach } from "@/detach";
import { sameLink } from "@/links/link";
import type { Link } from "@/links/link";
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

/** Where a browser history entry records the runtime entry it stands for. */
const ENTRY_KEY = `${BRAND}.entry`;

// Entry keys start over with every runtime, while browser entries outlive a reload: tags name their runtime too.
const tagPrefixes = new WeakMap<object, string>();

const tagPrefixOf = (runtime: object): string => {
  const prefix =
    tagPrefixes.get(runtime) ?? `${Math.random().toString(36).slice(2)}/`;
  tagPrefixes.set(runtime, prefix);
  return prefix;
};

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
  const urlOf = (entry: HistoryEntry): string => {
    const shown = topOf(entryCommitted(entry, slot));
    return shown === null ? home : (options.toUrl(shown) ?? currentUrl());
  };
  const tagPrefix = tagPrefixOf(runtime);
  const tagged = (key: string) => ({ [ENTRY_KEY]: `${tagPrefix}${key}` });
  /** The runtime entry a browser entry stands for; null when another runtime (or nobody) tagged it. */
  const entryKeyOf = (state: unknown): string | null => {
    if (typeof state !== "object" || state === null || !(ENTRY_KEY in state)) {
      return null;
    }
    const tag: unknown = Reflect.get(state, ENTRY_KEY);
    return typeof tag === "string" && tag.startsWith(tagPrefix)
      ? tag.slice(tagPrefix.length)
      : null;
  };

  // Neighbouring browser entries by the key of the runtime entry they stand for, and which one the browser is on.
  // Only those it surely holds: a `history.go` to one it does not have does nothing, or leaves the app.
  let mirrored: readonly string[] = [];
  let at = 0;
  // Where the adapter's own `history.go` will land, until its popstate. One at a time: that popstate catches up with
  // what the runtime did meanwhile.
  let landing: number | null = null;
  // The restore the last popstate asked for. Until the runtime leaves `from`, the browser is ahead of it.
  let requested: { readonly from: string | undefined } | null = null;
  // A restore or an open the adapter waits for can outlast it.
  let connected = true;

  /**
   * The browser's entry stands for the runtime's current one from here on. `before` is what is known to precede it;
   * what follows it is not known.
   */
  const claim = (before: readonly string[]) => {
    const { entries, index } = store.getCanonicalSnapshot().history;
    const current = entries[index];
    if (current !== undefined) {
      // From its other entry on, when that is among them: a key names one place.
      mirrored = [
        ...before.slice(before.indexOf(current.key) + 1),
        current.key,
      ];
      at = mirrored.length - 1;
      history.replaceState(tagged(current.key), "", currentUrl());
    }
  };

  /**
   * Brings the browser to the runtime's current entry: first to the newest entry up to it that the browser holds,
   * then on through the ones it is missing.
   */
  const follow = () => {
    const { entries, index } = store.getCanonicalSnapshot().history;
    const current = entries[index];
    if (
      !connected ||
      landing !== null ||
      current === undefined ||
      current.key === requested?.from
    ) {
      return;
    }
    requested = null;
    const path = entries.slice(0, index + 1);
    const base = path.findLast(({ key }) => mirrored.includes(key));
    // With none of them held, all it holds is newer: its first entry becomes the current one.
    const target = base === undefined ? 0 : mirrored.indexOf(base.key);
    if (target !== at) {
      landing = target;
      history.go(target - at);
      return;
    }
    if (base !== undefined && base !== current) {
      for (const entry of path.slice(path.indexOf(base) + 1)) {
        history.pushState(tagged(entry.key), "", urlOf(entry));
        // Past the limit the browser drops its oldest entries too.
        mirrored = [...mirrored.slice(0, at + 1), entry.key].slice(
          -HISTORY_LIMIT
        );
        at = mirrored.length - 1;
      }
      return;
    }
    const url = urlOf(current);
    if (url !== currentUrl() || entryKeyOf(history.state) !== current.key) {
      history.replaceState(tagged(current.key), "", url);
      mirrored = mirrored.with(at, current.key);
    }
  };

  const onPopState = (event: { readonly state: unknown }) => {
    const { entries, index } = store.getCanonicalSnapshot().history;
    const key = entryKeyOf(event.state);
    const held = key === null ? -1 : mirrored.indexOf(key);
    if (landing !== null && held !== -1) {
      // A press of the user's can get in first: the adapter's own then lands as far from there as it would from here.
      const later = landing + held - at;
      const waits =
        held !== landing && held !== at && mirrored[later] !== undefined;
      landing = waits ? later : null;
      at = held;
      follow();
      return;
    }
    landing = null;
    if (
      key !== null &&
      held !== at &&
      entries.some((entry) => entry.key === key)
    ) {
      mirrored = held === -1 ? [key] : mirrored;
      at = mirrored.indexOf(key);
      detach(restoreOrStay(key, entries[index]?.key));
      return;
    }
    // The very entry the browser was on means a copy of it, so what precedes it is not known either.
    claim(held === at ? [] : mirrored.slice(0, Math.max(held, 0)));
    detach(openHere());
  };

  /**
   * Opens the URL of a browser entry the runtime does not have (dropped from its history, or from before a reload)
   * in place of the current entry; when the runtime stays as it is, the URL of what it shows comes back.
   */
  const openHere = async () => {
    requested = null;
    const url = currentUrl();
    const link = options.fromUrl(url);
    if (link !== null) {
      await runtime.actions.open(link, { history: "replace" });
    } else if (url === home) {
      await runtime.actions.close(slot, { history: "replace" });
    } else {
      return;
    }
    follow();
  };

  /** Goes to the entry the browser moved to; when the runtime stays (a leave guard's veto), the browser comes back. */
  const restoreOrStay = async (key: string, from: string | undefined) => {
    const request = { from };
    requested = request;
    await runtime.actions.goTo(key);
    if (requested === request) {
      requested = null;
      follow();
    }
  };

  internals.urls.current = { fromUrl: options.fromUrl, toUrl: options.toUrl };
  claim([]);
  const stopFollowing = store.subscribe(follow);
  host.addEventListener("popstate", onPopState);
  const opened = options.fromUrl(currentUrl());
  if (
    opened !== null &&
    !sameLink(
      opened,
      topOf(store.getCanonicalSnapshot().surfaces[slot]?.committed ?? null)
    )
  ) {
    detach(runtime.actions.open(opened, { history: "replace" }));
  }

  return () => {
    connected = false;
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

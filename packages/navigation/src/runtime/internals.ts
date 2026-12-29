import type { Clock } from "@usespice/core";

import type { Link } from "@/links/link";
import type { NavOutcome } from "@/runtime/context";
import type { ReportEntrypointError } from "@/runtime/errors";
import type { LeaveGuards } from "@/runtime/guards";
import type { LoaderCache } from "@/runtime/loaders";
import type { TileRedirects } from "@/runtime/tile-redirects";
import type { PresentedState } from "@/state/presented";
import type { KeepAlive } from "@/tiles/keep";
import type { RenderRecorder } from "@/tracing/recorder";

/** A React root presenting the runtime: while attached, the `navigation` store shows what it committed. */
export interface Presenter {
  readonly publish: (state: PresentedState) => void;
  readonly detach: () => void;
}

/** How links map to URLs, when the app has connected browser history. */
export interface UrlMapping {
  readonly toUrl: (link: Link) => string | null;
  readonly fromUrl: (href: string) => Link | null;
}

/**
 * The navigations a move of the browser asks for, in place of the current entry or to another one. `visit` aborts as
 * soon as another navigation supersedes the one asked for; its outcome can take longer, as long as a loader does.
 */
export interface Visits {
  readonly canOpen: (link: Link) => boolean;
  readonly close: (slot: string, visit: AbortController) => Promise<NavOutcome>;
  readonly goTo: (key: string, visit: AbortController) => Promise<NavOutcome>;
  readonly open: (link: Link, visit: AbortController) => Promise<NavOutcome>;
}

/** What the React layer and browser history need from a runtime beyond its public surface. */
export interface RuntimeInternals {
  readonly loaders: LoaderCache;
  readonly redirects: TileRedirects;
  readonly guards: LeaveGuards;
  readonly keep: KeepAlive;
  readonly report: ReportEntrypointError;
  readonly clock: Clock;
  readonly attachPresenter: () => Presenter;
  /** Where views report renders and loading fallbacks. */
  readonly renders: RenderRecorder;
  /** Set while browser history is connected; `<Link>` falls back to it for hrefs. */
  readonly urls: { current: UrlMapping | null };
  /** What browser history drives the runtime with. */
  readonly visits: Visits;
}

const internals = new WeakMap<object, RuntimeInternals>();

export const registerInternals = (
  runtime: object,
  parts: RuntimeInternals
): void => {
  internals.set(runtime, parts);
};

export class ForeignRuntimeError extends TypeError {
  override readonly name = "ForeignRuntimeError";

  constructor() {
    super("This navigation runtime was not made by createNavigationRuntime");
  }
}

export const internalsOf = (runtime: object): RuntimeInternals => {
  const parts = internals.get(runtime);
  if (parts === undefined) {
    throw new ForeignRuntimeError();
  }
  return parts;
};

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

/** What the React layer and browser adapter need beyond the public runtime. */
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
  /** Restore the browser's URL in place, even if the host handles explicit opens. */
  readonly openUrl: (link: Link) => Promise<NavOutcome>;
  /** Set while browser history is connected; `<Link>` falls back to it for hrefs. */
  readonly urls: { current: UrlMapping | null };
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

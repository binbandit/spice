import { isOpenable } from "@/availability";
import type { EntryRecord } from "@/catalog/records";
import { coveringSlots, followersOf } from "@/catalog/surfaces";
import type { Disposition, PreloadCause } from "@/entrypoints/types";
import { sameLink } from "@/links/link";
import type { Link } from "@/links/link";
import { isExternal, isHandled, isRedirect } from "@/links/outcomes";
import type { HistoryMode, Redirect } from "@/links/outcomes";
import type { Attempt } from "@/runtime/attempt";
import { entryOf, preloadChunks } from "@/runtime/context";
import type { NavOutcome, RuntimeContext } from "@/runtime/context";
import { departureOf } from "@/runtime/departure";
import type { Confirmations } from "@/runtime/guards";
import type { LoadOutcome } from "@/runtime/loader-run";
import {
  MAX_REDIRECT_HOPS,
  RedirectLimitError,
} from "@/runtime/redirect-limit-error";
import { UnknownRedirectTargetError } from "@/runtime/unknown-redirect-target-error";
import { UnknownResolveOutcomeError } from "@/runtime/unknown-resolve-outcome-error";
import { topOf } from "@/state/committed";
import type { NavigationCommand } from "@/state/types";

export interface OpenRequest {
  /** Only ordinary opens go to the host. Stack pushes, restores and promoting a tab stay local. */
  readonly command: "open" | "push" | "local";
  readonly history: HistoryMode;
  readonly disposition: Disposition;
  readonly cause: PreloadCause;
  readonly hops: number;
  /** A mounted redirect owns only its replacement ticket, including any subsequent redirect. */
  readonly handoff?: {
    readonly attach: (attempt: Attempt) => void;
    readonly valid: () => boolean;
    readonly asked: Confirmations;
  };
  /** Ordinary opens can join a tileset once the resolver lets the link through. */
  readonly routeTile?: (
    link: Link,
    signal: AbortSignal
  ) => Promise<NavOutcome> | null;
}

const isPromiseLike = (value: unknown): value is PromiseLike<unknown> =>
  typeof value === "object" &&
  value !== null &&
  "then" in value &&
  typeof value.then === "function";

type Resolved =
  | { readonly kind: "continue" }
  | { readonly kind: "done" }
  | { readonly kind: "external"; readonly url: string }
  | { readonly kind: "redirect"; readonly redirect: Redirect }
  | { readonly kind: "failed"; readonly error: unknown };

const reportFor =
  (context: RuntimeContext, link: Link) =>
  (error: unknown, source?: "loader" | "resolve"): void =>
    context.report({
      entrypointId: link.entrypointId,
      error,
      phase: "preload",
      surface: link.surface,
      ...(source === undefined ? {} : { source }),
    });

/** Clears the slot's pending open when it is still this attempt's. */
const cancelPending = (
  context: RuntimeContext,
  slot: string,
  attempt: Attempt
): void => {
  context.store.dispatch({
    kind: "cancel-pending",
    surface: slot,
    ticket: attempt.ticket,
  });
};

const settleResolve = (outcome: unknown): Resolved => {
  if (outcome === undefined) {
    return { kind: "continue" };
  }
  if (isRedirect(outcome)) {
    return { kind: "redirect", redirect: outcome };
  }
  if (isExternal(outcome)) {
    return { kind: "external", url: outcome.url };
  }
  if (isHandled(outcome)) {
    return { kind: "done" };
  }
  return { error: new UnknownResolveOutcomeError(), kind: "failed" };
};

/** Runs the entry's `resolve` hook; a slow one shows as a resolving pending open on the slot. */
const runResolve = async (
  context: RuntimeContext,
  resolve: NonNullable<EntryRecord["shape"]["resolve"]>,
  link: Link,
  attempt: Attempt,
  disposition: Disposition
): Promise<Resolved> => {
  let outcome: unknown;
  try {
    outcome = resolve(link, {
      deps: context.deps,
      disposition,
      signal: attempt.signal,
    });
  } catch (error) {
    return { error, kind: "failed" };
  }
  if (!isPromiseLike(outcome)) {
    return settleResolve(outcome);
  }
  // The resolver itself may already have started a newer open.
  if (attempt.current) {
    context.store.dispatch({
      kind: "open-pending",
      link,
      resolving: true,
      ticket: attempt.ticket,
    });
  }
  try {
    return settleResolve(await outcome);
  } catch (error) {
    return { error, kind: "failed" };
  }
};

/**
 * Runs `work` (sync or async), reporting what it throws or rejects with, unless `signal` aborted first: a hook
 * that honors its signal rejects when a newer navigation supersedes it, and that is no failure.
 */
const reportFailure = async (
  work: () => unknown,
  signal: AbortSignal,
  report: (error: unknown) => void
): Promise<void> => {
  try {
    await work();
  } catch (error) {
    if (!signal.aborted) {
      report(error);
    }
  }
};

/** Waits for `thenable` to settle either way: a failed view chunk is for its error boundary to show. */
const settledEitherWay = async (
  thenable: PromiseLike<unknown>
): Promise<void> => {
  try {
    await thenable;
  } catch {
    // Shown by the view's error boundary once it renders.
  }
};

/** The preload hook runs beside the loader; it is fire and forget, and its failures are reported. */
export const runPreloadHook = (
  context: RuntimeContext,
  entry: EntryRecord,
  link: Link,
  cause: PreloadCause,
  signal: AbortSignal
): void => {
  const { shape } = entry;
  if (shape.preload === undefined) {
    return;
  }
  void reportFailure(
    () => shape.preload?.(link, { cause, deps: context.deps, signal }),
    signal,
    reportFor(context, link)
  );
};

const noop = (): undefined => undefined;

/**
 * Starts what an open of `link` would (chunks, loader, preload hook) without opening it; returns the release. A value
 * loaded by an earlier prepare is enough, unless `fresh`.
 */
export const prepareLink = (
  context: RuntimeContext,
  link: Link,
  cause: PreloadCause,
  { fresh = false } = {}
): (() => void) => {
  const entry = entryOf(context.catalog, link);
  if (entry === null || !isOpenable(context.gate.of(link))) {
    return noop;
  }
  preloadChunks(context, entry);
  const run = fresh
    ? context.loaders.start(link, cause)
    : context.loaders.prepare(link, cause);
  const release = run?.own() ?? noop;
  const controller = new AbortController();
  runPreloadHook(context, entry, link, cause, controller.signal);
  return () => {
    release();
    controller.abort();
  };
};

/** What `command` would bring back into following slots: each one's new link, where it changes to one. */
const followedInto = (
  context: RuntimeContext,
  command: NavigationCommand
): readonly Link[] => {
  const now = context.store.getCanonicalSnapshot().surfaces;
  const next = context.store.preview(command).surfaces;
  return followersOf(context.catalog.surfaces).flatMap(([follower]) => {
    const link = topOf(next[follower]?.committed ?? null);
    const before = topOf(now[follower]?.committed ?? null);
    return link === null || (before !== null && sameLink(before, link))
      ? []
      : [link];
  });
};

const commandFor = (link: Link, request: OpenRequest): NavigationCommand =>
  request.command === "push"
    ? { history: request.history, kind: "push", link }
    : { history: request.history, kind: "open", link };

/** Asks the leave guards about `command` and commits it as a transition; false when a guard vetoed or it went stale. */
const guardedCommit = async (
  context: RuntimeContext,
  attempt: Attempt,
  command: NavigationCommand,
  stillValid: () => boolean,
  asked?: Confirmations
): Promise<boolean> => {
  const departure = () => departureOf(context.store, command);
  if (context.guards.wouldAsk(departure())) {
    const allowed = await context.guards.allow(
      departure,
      attempt.signal,
      asked
    );
    if (!(allowed && attempt.current && stillValid())) {
      return false;
    }
  }
  context.store.dispatch(command, "transition");
  context.afterCommit();
  return true;
};

const followRedirect = (
  context: RuntimeContext,
  attempt: Attempt,
  from: Link,
  redirect: Redirect,
  request: OpenRequest
): Promise<NavOutcome> => {
  // A listener can start a newer open when it sees the pending link clear.
  cancelPending(context, from.surface, attempt);
  if (!attempt.current) {
    return Promise.resolve("dropped");
  }
  const report = reportFor(context, from);
  if (request.hops >= MAX_REDIRECT_HOPS) {
    report(new RedirectLimitError(request.hops + 1));
    return Promise.resolve("dropped");
  }
  const target = context.resolveLink(redirect.link);
  if (entryOf(context.catalog, target) === null) {
    report(new UnknownRedirectTargetError(target));
    return Promise.resolve("dropped");
  }
  const stays =
    request.command === "push" &&
    context.catalog.surfaces[target.surface] === "stack";
  return openLink(context, target, {
    ...request,
    command: stays ? "push" : "open",
    history: redirect.history === "push" ? "push" : request.history,
    hops: request.hops + 1,
  });
};

/**
 * The open pipeline: host, availability, resolve, a pending ticket on the slot, chunks and loader, leave guards, then
 * a transition commit. Every async step re-checks that this is still the newest navigation over the slot; a
 * superseded open resolves `dropped` once its loader settles and never commits.
 */
export const openLink = async (
  context: RuntimeContext,
  link: Link,
  request: OpenRequest
): Promise<NavOutcome> => {
  const openInHost =
    request.command === "open" ? context.openInHost : undefined;
  const entry = entryOf(context.catalog, link);
  if (entry === null && openInHost === undefined) {
    return "dropped";
  }
  const slot = link.surface;
  const attempt = context.attempts.begin([
    slot,
    ...coveringSlots(context.catalog.surfaces, slot),
  ]);
  const { handoff } = request;
  if (handoff !== undefined) {
    handoff.attach(attempt);
    attempt.own(() => cancelPending(context, slot, attempt));
  }
  const current = () => attempt.current && (handoff?.valid() ?? true);
  const canOpen = () =>
    context.isLive(link) && isOpenable(context.gate.of(link));
  const stillOpenable = () => current() && canOpen();
  try {
    if (openInHost !== undefined && current()) {
      // A host open has no local ticket to replace the one we just superseded.
      context.store.dispatch({ kind: "cancel-pending", surface: slot });
      if (current() && openInHost(link) === true) {
        return "presented";
      }
    }
    if (entry === null || !stillOpenable()) {
      return "dropped";
    }
    // A tab with no resolver joins immediately, so successive opens in one turn can both place tabs.
    const { resolve } = entry.shape;
    const resolved: Resolved =
      resolve === undefined
        ? { kind: "continue" }
        : await runResolve(
            context,
            resolve,
            link,
            attempt,
            request.disposition
          );
    if (!current() || (resolve !== undefined && !canOpen())) {
      return "dropped";
    }
    if (resolved.kind !== "continue") {
      if (resolved.kind === "failed") {
        reportFor(context, link)(resolved.error, "resolve");
        return "dropped";
      }
      if (resolved.kind === "external") {
        context.openExternal(resolved.url, {
          disposition: request.disposition,
        });
        return "presented";
      }
      if (resolved.kind === "done") {
        return "presented";
      }
      return await followRedirect(
        context,
        attempt,
        link,
        resolved.redirect,
        request
      );
    }
    const routed = request.routeTile?.(link, attempt.signal);
    if (routed) {
      return await routed;
    }
    context.store.dispatch({
      kind: "open-pending",
      link,
      ticket: attempt.ticket,
    });
    preloadChunks(context, entry);
    const run = context.loaders.start(link, request.cause);
    if (run !== null) {
      attempt.own(run.own());
    }
    runPreloadHook(context, entry, link, request.cause, attempt.signal);
    // Follow memory will put these back when the open commits: they load beside it, not after.
    for (const followed of followedInto(context, commandFor(link, request))) {
      attempt.own(prepareLink(context, followed, "prepare", { fresh: true }));
    }
    const view = entry.view.load();
    const [outcome] = await Promise.all([
      run?.settled ??
        Promise.resolve<LoadOutcome>({ kind: "value", value: undefined }),
      settledEitherWay(view),
    ]);
    if (!current()) {
      return "dropped";
    }
    if (outcome.kind === "redirect") {
      return await followRedirect(
        context,
        attempt,
        link,
        outcome.redirect,
        request
      );
    }
    if (outcome.kind !== "value") {
      if (outcome.kind === "rejected") {
        reportFor(context, link)(outcome.error, "loader");
      }
      return "dropped";
    }
    if (!stillOpenable()) {
      return "dropped";
    }
    const committed = await guardedCommit(
      context,
      attempt,
      commandFor(link, request),
      stillOpenable,
      handoff?.asked
    );
    return committed ? "presented" : "dropped";
  } finally {
    // Whatever ended this open, its pending ticket goes (a newer open's ticket is left alone).
    cancelPending(context, slot, attempt);
    attempt.end();
  }
};

import { isOpenable } from "@/availability";
import { slotNames } from "@/catalog/surfaces";
import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import type { Attempt } from "@/runtime/attempt";
import { entryOf, preloadChunks } from "@/runtime/context";
import type { NavOutcome, RuntimeContext } from "@/runtime/context";
import { departureBetween } from "@/runtime/departure";
import type { LoaderRun } from "@/runtime/loader-run";
import { openLink } from "@/runtime/open";
import {
  MAX_REDIRECT_HOPS,
  RedirectLimitError,
} from "@/runtime/redirect-limit-error";
import { UnknownRedirectTargetError } from "@/runtime/unknown-redirect-target-error";
import { linksOf } from "@/state/committed";
import type { Committed } from "@/state/committed";
import { entryCommitted } from "@/state/history";
import type { HistoryEntry } from "@/state/types";

interface RestoreRun {
  readonly slot: string;
  readonly link: Link;
  readonly run: LoaderRun;
}

const slotsOf = (
  context: RuntimeContext,
  entry: HistoryEntry
): Readonly<Record<string, Committed>> =>
  Object.fromEntries(
    slotNames(context.catalog.surfaces).map((slot) => [
      slot,
      entryCommitted(entry, slot),
    ])
  );

/** Starts the loaders of the entry's links that the slots do not already show. */
const startRuns = (
  context: RuntimeContext,
  entry: HistoryEntry,
  attempt: Attempt
): readonly RestoreRun[] => {
  const { surfaces } = context.store.getCanonicalSnapshot();
  const runs: RestoreRun[] = [];
  for (const slot of slotNames(context.catalog.surfaces)) {
    const shown = new Set(
      linksOf(surfaces[slot]?.committed ?? null).map((link) =>
        locationText(link)
      )
    );
    for (const link of linksOf(entryCommitted(entry, slot))) {
      const catalogEntry = entryOf(context.catalog, link);
      if (catalogEntry === null || shown.has(locationText(link))) {
        continue;
      }
      preloadChunks(context, catalogEntry);
      const run = context.loaders.start(link, "restore");
      if (run !== null) {
        attempt.own(run.own());
        runs.push({ link, run, slot });
      }
    }
  }
  return runs;
};

/** The entry with `from` replaced by `to` in `slot` (a restored link whose loader redirected within its slot). */
const rewrite = (
  entry: HistoryEntry,
  slot: string,
  from: Link,
  to: Link
): HistoryEntry => {
  const committed = entryCommitted(entry, slot);
  const next = Array.isArray(committed)
    ? Object.freeze(
        linksOf(committed).map((link) => (link === from ? to : link))
      )
    : to;
  return Object.freeze({ ...entry, [slot]: next });
};

/**
 * Shows `entry` in place of `stored`, the history entry it is: the same one, or with the redirects followed so far
 * written into it. Once history holds something else there (its screen closed, its links changed), nothing is shown.
 */
const restoreEntry = async (
  context: RuntimeContext,
  stored: HistoryEntry,
  entry: HistoryEntry,
  attempt: Attempt,
  hops: number
): Promise<NavOutcome> => {
  const { key } = stored;
  const current = () =>
    attempt.current &&
    context.store.getCanonicalSnapshot().history.entries.includes(stored);
  if (!current()) {
    return "dropped";
  }
  const runs = startRuns(context, entry, attempt);
  const outcomes = await Promise.all(runs.map(({ run }) => run.settled));
  if (!current()) {
    return "dropped";
  }
  let rewritten = entry;
  let elsewhere: Link | null = null;
  for (const [index, outcome] of outcomes.entries()) {
    const restored = runs[index];
    if (restored === undefined || outcome.kind === "value") {
      continue;
    }
    const fail = (error: unknown, source?: "loader"): "dropped" => {
      // Over before anyone hears of it, so a step they answer with counts from the screen on show.
      attempt.end();
      context.report({
        entrypointId: restored.link.entrypointId,
        error,
        phase: "preload",
        surface: restored.slot,
        ...(source === undefined ? {} : { source }),
      });
      return "dropped";
    };
    if (outcome.kind === "aborted") {
      return "dropped";
    }
    if (outcome.kind === "rejected") {
      return fail(outcome.error, "loader");
    }
    if (hops >= MAX_REDIRECT_HOPS) {
      return fail(new RedirectLimitError(hops + 1));
    }
    const target = outcome.redirect.link;
    if (entryOf(context.catalog, target) === null) {
      return fail(new UnknownRedirectTargetError(target));
    }
    if (!isOpenable(context.gate.of(target))) {
      return "dropped";
    }
    if (target.surface === restored.slot) {
      rewritten = rewrite(rewritten, restored.slot, restored.link, target);
    } else {
      elsewhere = target;
    }
  }
  if (elsewhere !== null) {
    return openLink(context, elsewhere, {
      cause: "open",
      command: "local",
      disposition: "here",
      history: "push",
      hops: hops + 1,
    });
  }
  if (rewritten !== entry) {
    // The redirect targets have loaders of their own to run before the entry shows.
    return restoreEntry(context, stored, rewritten, attempt, hops + 1);
  }
  context.store.dispatch(
    entry === stored
      ? { key, kind: "present" }
      : { entry, key, kind: "present" },
    "transition"
  );
  context.afterCommit();
  return "presented";
};

/**
 * Shows history entry `index` (back, forward, goTo, boot restore): leave guards first, then the loaders of the
 * links it brings back with cause `restore`, then a transition `present`. A loader that now redirects within its
 * slot rewrites that entry in place; one that redirects elsewhere opens the target instead.
 */
export const restoreTo = async (
  context: RuntimeContext,
  index: number
): Promise<NavOutcome> => {
  const state = context.store.getCanonicalSnapshot();
  const entry = state.history.entries[index];
  if (entry === undefined) {
    return "dropped";
  }
  // A restore replaces every slot at once, so it supersedes the pending opens of all of them.
  const attempt = context.attempts.begin(
    slotNames(context.catalog.surfaces),
    entry.key
  );
  try {
    const after = slotsOf(context, entry);
    const departure = () =>
      departureBetween(context.store.getCanonicalSnapshot(), after);
    if (
      attempt.current &&
      context.guards.wouldAsk(departure()) &&
      !(await context.guards.allow(departure, attempt.signal))
    ) {
      return "dropped";
    }
    return await restoreEntry(context, entry, entry, attempt, 0);
  } finally {
    attempt.end();
  }
};

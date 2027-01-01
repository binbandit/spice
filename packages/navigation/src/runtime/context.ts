import type { Catalog } from "@/catalog/catalog";
import { recordById } from "@/catalog/records";
import type { EntryRecord } from "@/catalog/records";
import type { Disposition } from "@/entrypoints/types";
import type { Link } from "@/links/link";
import type { Attempts } from "@/runtime/attempts";
import type { AvailabilityGate } from "@/runtime/availability-gate";
import type { ReportEntrypointError } from "@/runtime/errors";
import type { LeaveGuards } from "@/runtime/guards";
import type { LoaderCache } from "@/runtime/loaders";
import type { NavigationStore } from "@/state/store";

export type NavOutcome = "presented" | "dropped";

/** What the runtime's parts share. */
export interface RuntimeContext {
  readonly catalog: Catalog;
  readonly store: NavigationStore;
  readonly loaders: LoaderCache;
  readonly gate: AvailabilityGate;
  readonly isLive: (link: Link) => boolean;
  readonly guards: LeaveGuards;
  readonly attempts: Attempts;
  readonly deps: unknown;
  readonly report: ReportEntrypointError;
  readonly resolveLink: (link: Link) => Link;
  readonly openInHost: ((link: Link) => boolean) | undefined;
  readonly openExternal: (
    url: string,
    context: { readonly disposition: Disposition }
  ) => void;
  /** Runs after every navigation commit: history pruning and tile bookkeeping. */
  readonly afterCommit: () => void;
}

/** The record of the entrypoint `link` opens, when the catalog has it on that slot. */
export const entryOf = (catalog: Catalog, link: Link): EntryRecord | null => {
  const entry = recordById(catalog, link.entrypointId);
  return entry !== null && entry.surface === link.surface ? entry : null;
};

/** Starts loading the view chunk and every ancestor layout chunk of `entry`. */
export const preloadChunks = (
  context: RuntimeContext,
  entry: EntryRecord
): void => {
  entry.view.load();
  for (const id of entry.path) {
    recordById(context.catalog, id)?.layout?.load();
  }
};

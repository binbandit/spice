import { registerDevtools } from "@usespice/core";
import type { Unsubscribe } from "@usespice/core";

import type { Catalog } from "@/catalog/catalog";
import { slotNames } from "@/catalog/surfaces";
import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import { parseLocation } from "@/links/location";
import type { NavOutcome } from "@/runtime/context";
import { linksOf } from "@/state/committed";
import type { Committed } from "@/state/committed";
import type { NavigationStore } from "@/state/store";
import type { RenderRecorder } from "@/tracing/recorder";

const textsOf = (
  committed: Committed
): string | readonly (string | null)[] | null =>
  Array.isArray(committed)
    ? linksOf(committed).map((link) => locationText(link))
    : locationText(linksOf(committed)[0] ?? null);

/** Where the app is, as devtools show it: each slot's location texts and pending open, and the history position. */
const locationOf = (store: NavigationStore) => {
  const state = store.getCanonicalSnapshot();
  return {
    cause: state.cause,
    history: {
      entries: state.history.entries.length,
      index: state.history.index,
    },
    slots: slotNames(state.kinds).map((name) => {
      const slot = state.surfaces[name];
      const pending = slot?.pending ?? null;
      return {
        committed: textsOf(slot?.committed ?? null),
        kind: state.kinds[name] ?? "single",
        name,
        pending:
          pending === null
            ? null
            : { text: locationText(pending.link), ticket: pending.ticket },
      };
    }),
  };
};

/** Registers the runtime as a devtools `app` target when a hook is installed; it stays for the app's lifetime. */
export const registerApp = (parts: {
  readonly name: string;
  readonly catalog: Catalog;
  readonly store: NavigationStore;
  readonly open: (link: Link) => Promise<NavOutcome>;
  readonly renders: RenderRecorder;
}): Unsubscribe | null =>
  registerDevtools(() => ({
    budgets: () => parts.renders.budgets,
    currentLocation: () => locationOf(parts.store),
    entrypoints: () =>
      parts.catalog.entrypoints.map(({ id, surface }) => ({ id, surface })),
    kind: "app",
    name: parts.name,
    openLocation: (location) => {
      const parsed = parseLocation(parts.catalog, location);
      return parsed.ok
        ? parts.open(parsed.link)
        : { ok: false, reason: parsed.reason };
    },
    watchLocation: (listener) => parts.store.subscribe(() => listener()),
    watchRenders: (listener) => parts.renders.add(listener),
  }));

import { createStore, realClock } from "@usespice/core";
import type { Clock, ReadableStore } from "@usespice/core";

import { isOpenable } from "@/availability";
import type { Catalog } from "@/catalog/catalog";
import { recordOf } from "@/catalog/records";
import { followersOf, slotNames } from "@/catalog/surfaces";
import type { Surfaces } from "@/catalog/surfaces";
import { detach } from "@/detach";
import type { Disposition, PreloadCause } from "@/entrypoints/types";
import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import type { HistoryMode } from "@/links/outcomes";
import { Attempts } from "@/runtime/attempts";
import { AvailabilityGate } from "@/runtime/availability-gate";
import type { NavOutcome, RuntimeContext } from "@/runtime/context";
import { departureOf } from "@/runtime/departure";
import { registerApp } from "@/runtime/devtools";
import type { EntrypointError } from "@/runtime/errors";
import { FollowKeyMissingError } from "@/runtime/follow-key-missing-error";
import { LeaveGuards } from "@/runtime/guards";
import { registerInternals } from "@/runtime/internals";
import { LoaderCache } from "@/runtime/loaders";
import { openLink, prepareLink } from "@/runtime/open";
import { connectHistory, untouched } from "@/runtime/persistence";
import type { HistoryPersistence } from "@/runtime/persistence";
import { RekeyWithoutFollowError } from "@/runtime/rekey-without-follow-error";
import { restoreTo } from "@/runtime/restore";
import { SerialQueues } from "@/runtime/serial-queues";
import { committedFor, linksOf, topOf } from "@/state/committed";
import type { Committed } from "@/state/committed";
import { entryCommitted, stepTarget } from "@/state/history";
import type { PresentedState } from "@/state/presented";
import { StackSlotError } from "@/state/stack-slot-error";
import { createNavigationStore } from "@/state/store";
import type { NavigationStore } from "@/state/store";
import type { HistoryEntry } from "@/state/types";
import { createTiles } from "@/tiles/controller";
import type {
  OpenOptions,
  TileLayout,
  TilesetActions,
  TilesetReader,
} from "@/tiles/types";
import { RenderRecorder } from "@/tracing/recorder";
import type { RenderBudgets, RenderSink } from "@/tracing/types";

export interface RuntimeOptions<Facts, Deps> {
  /** How devtools label this app (default `app`). */
  readonly name?: string;
  /** What availability policies read; a change re-checks committed links. */
  readonly facts: ReadableStore<Facts>;
  /** Passed to every `preload`, `loader` and `resolve` context. */
  readonly deps?: Deps;
  /** For every following slot: the key its memory files content under, from what the followed slot shows. */
  readonly follow?: Readonly<Record<string, (link: Link) => string | null>>;
  /** Normalizes every opened link. */
  readonly resolveLink?: (link: Link) => Link;
  readonly onEntrypointError: (error: EntrypointError) => void;
  readonly openExternal?: (
    url: string,
    context: { readonly disposition: Disposition }
  ) => void;
  readonly history?: HistoryPersistence;
  readonly tilesets?: {
    readonly load: () => Promise<readonly TileLayout[] | null>;
    readonly save: (layouts: readonly TileLayout[]) => void;
    readonly onLoadError?: (error: unknown) => void;
    readonly onSaveError?: (error: unknown) => void;
  };
}

/** What the runtime runs on, beside its options: the app (`createSpiceApp`) passes these through. */
export interface RuntimeExtras {
  readonly clock?: Clock;
  /** Where views report how long they render and how long their loading fallbacks show. */
  readonly tracing?: RenderSink;
  /** Milliseconds per budget id; events past their budget say `overBudget` and get a performance measure. */
  readonly budgets?: RenderBudgets;
}

export interface NavigationActions extends TilesetActions {
  readonly open: (link: Link, options?: OpenOptions) => Promise<NavOutcome>;
  readonly replace: (link: Link) => Promise<NavOutcome>;
  /** Starts what an open would (availability, chunks, loader, preload hook); returns its cancel. */
  readonly prepare: (
    link: Link,
    options?: { readonly cause?: PreloadCause }
  ) => () => void;
  readonly invalidate: (link: Link | string) => void;
  readonly push: (link: Link) => void;
  readonly pop: (slot: string) => Promise<NavOutcome>;
  readonly close: (
    slot: string,
    options?: { readonly history?: HistoryMode }
  ) => Promise<NavOutcome>;
  /** Goes back when the entry on screen was opened over this slot, else closes it; twice in a row is still one step. */
  readonly dismiss: (slot: string) => void;
  readonly back: () => Promise<NavOutcome>;
  readonly forward: () => Promise<NavOutcome>;
  /**
   * A number moves that many distinct entries, a string names an entry key. Numbers, like `back` and `forward`,
   * count from the entry a pending restore is heading to.
   */
  readonly goTo: (target: number | string) => Promise<NavOutcome>;
  readonly rekey: (
    slot: string,
    change: { readonly from: string; readonly to: string }
  ) => void;
}

/** A runtime over a catalog of slots `S`: what it presents is typed per slot. */
export interface NavigationRuntime<S extends Surfaces = Surfaces> {
  readonly catalog: Catalog<S>;
  readonly store: NavigationStore<S>;
  /** The `navigation` store: what React committed while a presenter is attached, else canonical. */
  readonly navigation: ReadableStore<PresentedState<S>>;
  readonly actions: NavigationActions;
  readonly tilesets: TilesetReader;
  readonly slots: {
    readonly show: (slot: string) => void;
    readonly hide: (slot: string) => void;
  };
}

const noop = (): undefined => undefined;

const asItself = (link: Link): Link | null => link;

const defaultOpenExternal = (url: string): void => {
  if (typeof window !== "undefined") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
};

/** What each slot shows with nothing open: its index entrypoint (a stack holds it alone), or nothing. */
const idleOf = (catalog: Catalog): Readonly<Record<string, Committed>> =>
  Object.fromEntries(
    slotNames(catalog.surfaces).map((slot) => {
      const index = catalog.entrypoints.find(
        (entry) => entry.surface === slot && entry.index === true
      );
      return [
        slot,
        committedFor(
          catalog.surfaces[slot] ?? "single",
          index === undefined ? null : recordOf(index).handle.link()
        ),
      ];
    })
  );

const assertStack = (catalog: Catalog, slot: string): void => {
  if (catalog.surfaces[slot] !== "stack") {
    throw new StackSlotError(slot);
  }
};

/**
 * The navigation runtime over a catalog: the reducer store, the open pipeline (tickets, loaders, redirects,
 * resolve hooks, availability, leave guards), history restore and persistence, and tilesets.
 */
export function createNavigationRuntime<
  Facts,
  Deps,
  const S extends Surfaces = Surfaces,
>(
  catalog: Catalog<S>,
  options: RuntimeOptions<Facts, Deps>,
  extra?: RuntimeExtras
): NavigationRuntime<S>;
export function createNavigationRuntime<Facts, Deps>(
  catalog: Catalog,
  options: RuntimeOptions<Facts, Deps>,
  extra: RuntimeExtras = {}
): NavigationRuntime {
  const followKeys = options.follow ?? {};
  for (const [follower, followed] of followersOf(catalog.surfaces)) {
    if (!Object.hasOwn(followKeys, follower)) {
      throw new FollowKeyMissingError(follower, followed);
    }
  }
  const clock = extra.clock ?? realClock;
  const report = options.onEntrypointError;
  const loaders = new LoaderCache(catalog, options.deps);
  const gate = new AvailabilityGate(catalog, options.facts, report);
  const guards = new LeaveGuards();
  const attempts = new Attempts();
  // Tiles need the store and the store's follow keys need tiles (a route keys on its focused tab): late binding.
  let keyLinkOf = asItself;
  // Commits run tile bookkeeping, and tiles need the context first: bound once they exist.
  let afterCommit: () => void = noop;
  const followedOf = new Map(followersOf(catalog.surfaces));
  const store = createNavigationStore(catalog.surfaces, idleOf(catalog), {
    keyOf: (follower, state) => {
      const followed = followedOf.get(follower);
      const key = Object.hasOwn(followKeys, follower)
        ? followKeys[follower]
        : undefined;
      const shown =
        followed === undefined
          ? null
          : topOf(state.surfaces[followed]?.committed ?? null);
      const keyed = shown === null ? null : keyLinkOf(shown);
      return keyed === null || key === undefined ? null : key(keyed);
    },
  });

  const context: RuntimeContext = {
    afterCommit: () => afterCommit(),
    attempts,
    catalog,
    deps: options.deps,
    gate,
    guards,
    loaders,
    openExternal: options.openExternal ?? defaultOpenExternal,
    report,
    store,
  };
  const tiles = createTiles(context, {
    clock,
    tileFocus: extra.tracing?.tileFocus,
    open: (link: Link, openOptions?: OpenOptions) =>
      actions.open(link, openOptions),
    ...(options.tilesets === undefined
      ? {}
      : { persistence: options.tilesets }),
  });
  keyLinkOf = tiles.keyLink;

  /** Drops history entries whose links can no longer open (a retained link survives while it is committed). */
  const pruneHistory = (): void => {
    const state = store.getCanonicalSnapshot();
    const current = state.history.entries[state.history.index];
    const keeps = (entry: HistoryEntry) =>
      slotNames(catalog.surfaces).every((slot) => {
        const shown = new Set(
          linksOf(state.surfaces[slot]?.committed ?? null).map((link) =>
            locationText(link)
          )
        );
        return linksOf(entryCommitted(entry, slot)).every((link) => {
          const availability = gate.of(link);
          return (
            tiles.isLive(link) &&
            (isOpenable(availability) ||
              (availability.kind === "retained" &&
                shown.has(locationText(link))))
          );
        });
      });
    const drop = state.history.entries
      .filter((entry) => entry !== current && !keeps(entry))
      .map((entry) => entry.key);
    if (drop.length > 0) {
      store.dispatch({ drop, kind: "prune-history" });
    }
  };

  afterCommit = () => {
    tiles.afterCommit();
    pruneHistory();
  };

  // Facts that make a committed link unavailable close its slot in place: the user did not navigate.
  options.facts.subscribe(() => {
    const state = store.getCanonicalSnapshot();
    let closed = false;
    for (const slot of slotNames(catalog.surfaces)) {
      const links = linksOf(state.surfaces[slot]?.committed ?? null);
      if (links.some((link) => gate.of(link).kind === "unavailable")) {
        store.dispatch({ history: "replace", kind: "close", surface: slot });
        closed = true;
      }
    }
    if (closed) {
      afterCommit();
    }
  });

  const navigation = createStore<PresentedState>(store.getState(), {
    name: "navigation",
  });
  let presenters = 0;
  store.subscribe((event) => {
    if (presenters === 0) {
      navigation.set(store.getState(), {
        commit: event.kind === "transition" ? "transition" : "default",
      });
    }
  });

  let navigated = false;
  const pushes = new SerialQueues();

  const openNow = (
    link: Link,
    openOptions: OpenOptions,
    visit?: AbortController
  ): Promise<NavOutcome> =>
    openLink(context, link, {
      cause: "open",
      command: "open",
      disposition: openOptions.disposition ?? "here",
      history: openOptions.history ?? "push",
      hops: 0,
      visit,
      routeTile: (target, signal) =>
        tiles.routeOpen(target, openOptions, signal),
    });

  // Saved tilesets decide where a tab opens, so opens during boot wait for them.
  const openAfterTiles = async (
    link: Link,
    openOptions: OpenOptions,
    visit?: AbortController
  ): Promise<NavOutcome> => {
    await tiles.reader.settled();
    return openNow(link, openOptions, visit);
  };

  const open = (
    link: Link,
    openOptions: OpenOptions = {},
    visit?: AbortController
  ): Promise<NavOutcome> => {
    navigated = true;
    const target = options.resolveLink?.(link) ?? link;
    return tiles.loading()
      ? openAfterTiles(target, openOptions, visit)
      : openNow(target, openOptions, visit);
  };

  const close = async (
    slot: string,
    { history = "push" }: { readonly history?: HistoryMode } = {},
    visit?: AbortController
  ): Promise<NavOutcome> => {
    navigated = true;
    const attempt = attempts.begin([slot], { visit });
    try {
      if (!attempt.current) {
        return "dropped";
      }
      const command = { history, kind: "close", surface: slot } as const;
      const departure = () => departureOf(store, command);
      if (guards.wouldAsk(departure())) {
        const allowed = await guards.allow(departure, attempt.signal);
        if (!(allowed && attempt.current)) {
          return "dropped";
        }
      }
      // What the slot falls back to starts loading now, so closing does not flash a loading view.
      for (const link of linksOf(
        store.getCanonicalSnapshot().idle[slot] ?? null
      )) {
        loaders.start(link, "open");
      }
      store.dispatch(command);
      afterCommit();
      return "presented";
    } finally {
      attempt.end();
    }
  };

  const popTop = async (slot: string): Promise<NavOutcome> => {
    navigated = true;
    const top = topOf(
      store.getCanonicalSnapshot().surfaces[slot]?.committed ?? null
    );
    if (top === null) {
      return "dropped";
    }
    const attempt = attempts.begin([slot]);
    try {
      if (!attempt.current) {
        return "dropped";
      }
      const command = { history: "push", kind: "pop", link: top } as const;
      const departure = () => departureOf(store, command);
      if (guards.wouldAsk(departure())) {
        const allowed = await guards.allow(departure, attempt.signal);
        if (!(allowed && attempt.current)) {
          return "dropped";
        }
      }
      const before = store.getCanonicalSnapshot();
      store.dispatch(command);
      afterCommit();
      return store.getCanonicalSnapshot() === before ? "dropped" : "presented";
    } finally {
      attempt.end();
    }
  };

  /** Counts from the entry a pending restore is heading to, else from the current one: quick presses add up. */
  const step = (count: number): Promise<NavOutcome> => {
    navigated = true;
    const { history, kinds } = store.getCanonicalSnapshot();
    const pending = history.entries.findIndex(
      (entry) => entry.key === attempts.destination
    );
    const from = pending === -1 ? history : { ...history, index: pending };
    const index = stepTarget(from, count, kinds);
    return index === null
      ? Promise.resolve("dropped")
      : restoreTo(context, index);
  };

  const goToEntry = (
    key: string,
    visit?: AbortController
  ): Promise<NavOutcome> => {
    navigated = true;
    const index = store
      .getCanonicalSnapshot()
      .history.entries.findIndex((entry) => entry.key === key);
    return index === -1
      ? Promise.resolve("dropped")
      : restoreTo(context, index, visit);
  };

  const actions: NavigationActions = {
    ...tiles.actions,
    back: () => step(-1),
    close: (slot, closeOptions) => close(slot, closeOptions),
    dismiss: (slot) => {
      const { history, kinds } = store.getCanonicalSnapshot();
      // Dismissing is about the screen the user sees, so it does not add to a pending restore.
      const opened = history.entries[history.index]?.openedOver === slot;
      const under = opened ? stepTarget(history, -1, kinds) : null;
      if (under === null) {
        detach(close(slot));
      } else if (history.entries[under]?.key !== attempts.destination) {
        navigated = true;
        detach(restoreTo(context, under));
      }
    },
    forward: () => step(1),
    goTo: (target) =>
      typeof target === "number" ? step(target) : goToEntry(target),
    invalidate: (target) => loaders.invalidate(target),
    open: (link, openOptions) => open(link, openOptions),
    pop: (slot) => {
      assertStack(catalog, slot);
      return popTop(slot);
    },
    prepare: (link, { cause = "prepare" } = {}) =>
      prepareLink(context, link, cause),
    // Pushes onto one slot run one after another, each starting when the previous settled.
    push: (link) => {
      assertStack(catalog, link.surface);
      navigated = true;
      const target = options.resolveLink?.(link) ?? link;
      pushes.enqueue(link.surface, () =>
        openLink(context, target, {
          cause: "open",
          command: "push",
          disposition: "here",
          history: "push",
          hops: 0,
        })
      );
    },
    rekey: (slot, change) => {
      if (!followedOf.has(slot)) {
        throw new RekeyWithoutFollowError(slot);
      }
      tiles.rekey(slot, change, (carried) =>
        store.dispatch({
          ...change,
          kind: "rekey",
          surface: slot,
          ...(carried === undefined ? {} : { carried }),
        })
      );
      afterCommit();
    },
    replace: (link) => open(link, { history: "replace" }),
  };

  if (options.history !== undefined) {
    connectHistory(context, options.history, {
      restore: (index) => restoreTo(context, index),
      untouched: () => !navigated && untouched(store.getCanonicalSnapshot()),
      ready: () => tiles.reader.settled(),
    });
  }

  const renders = new RenderRecorder(extra.budgets, extra.tracing?.tileCommit);
  const { tracing } = extra;
  if (tracing !== undefined) {
    renders.add((event) => tracing.record(event));
  }
  registerApp({ catalog, name: options.name ?? "app", open, renders, store });

  const runtime: NavigationRuntime = {
    actions,
    catalog,
    navigation,
    slots: tiles.slots,
    store,
    tilesets: tiles.reader,
  };
  registerInternals(runtime, {
    attachPresenter: () => {
      presenters += 1;
      let attached = true;
      return {
        detach: () => {
          if (attached) {
            attached = false;
            presenters -= 1;
            navigation.set(store.getState());
          }
        },
        publish: (state) => navigation.set(state, { commit: "default" }),
      };
    },
    clock,
    guards,
    keep: tiles.keep,
    redirects: tiles.redirects,
    renders,
    urls: { current: null },
    visits: {
      canOpen: (link) =>
        isOpenable(gate.of(options.resolveLink?.(link) ?? link)),
      close: (slot, visit) => close(slot, { history: "replace" }, visit),
      goTo: goToEntry,
      open: (link, visit) => open(link, { history: "replace" }, visit),
    },
    loaders,
    report,
  });
  return runtime;
}

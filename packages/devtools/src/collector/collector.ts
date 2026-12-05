// The runtime side: tracks what registered with the hook and answers a panel over a channel.
//
// Until a panel sends `watch`, the collector only keeps its target maps: no store listeners, no batching and no
// serialization. Watching attaches non-demanding commit listeners (`holdCommits`), so a panel never keeps a store
// observed or a derived store recomputing.
import type {
  AppTarget,
  Commit,
  DerivedStoreTarget,
  DevtoolsTarget,
  MeasureEntry,
  Measures,
  RegistryTarget,
  RenderEvent,
  RpcEdgeTarget,
  StoreTarget,
  Unsubscribe,
} from "@usespice/core";

import type { DevtoolsChannel } from "@/channel/channel";
import { encodeValue } from "@/collector/encode";
import { attachDevtoolsHook } from "@/collector/hub";
import type { DevtoolsHub } from "@/collector/hub";
import { asRenderEvent, budgetsOf } from "@/collector/renders";
import { declarationSite } from "@/collector/site";
import { isPanelMessage, protocolVersion } from "@/protocol";
import type {
  AppRow,
  Collection,
  EdgeRow,
  FamilyRow,
  GraphRow,
  PanelMessage,
  ProcessMessage,
  RowPatch,
  Snapshot,
  SnapshotPatch,
  StoreCommit,
  StoreRow,
} from "@/protocol";

export interface CollectorOptions {
  readonly channel: DevtoolsChannel<ProcessMessage>;
  /** Shown by panels and the agent bridge; defaults to the page URL, which follows the page as it navigates. */
  readonly label?: string;
  /** Defaults to the hook installed by `@usespice/devtools/install`, or a late one. */
  readonly hub?: DevtoolsHub;
  /** Runs `flush` once the current task is done; batches commits and patches per task. */
  readonly schedule?: (flush: () => void) => void;
  /** Roughly the largest JSON a `store-value` carries. */
  readonly valueBudget?: number;
  readonly now?: () => number;
}

export interface Collector {
  /** Pass to `createStores(..., { measures })`; entries are dropped unless a panel is measuring. */
  readonly measures: Measures;
  readonly stop: () => void;
}

type Entry =
  | {
      readonly kind: "store";
      readonly name: string;
      readonly target: StoreTarget;
    }
  | {
      readonly kind: "derived";
      readonly name: string;
      readonly target: DerivedStoreTarget;
    }
  | {
      readonly kind: "graph";
      readonly name: string;
      readonly target: RegistryTarget;
    }
  | {
      readonly kind: "edge";
      readonly name: string;
      readonly target: RpcEdgeTarget;
    }
  | { readonly kind: "app"; readonly name: string; readonly target: AppTarget };

const collectionOf = {
  app: "apps",
  derived: "stores",
  edge: "edges",
  graph: "graphs",
  store: "stores",
} as const satisfies Record<Entry["kind"], Collection>;

const maxPendingMeasures = 5000;
const maxPendingRenders = 5000;

const defaultSchedule = (flush: () => void): void => {
  setTimeout(flush, 0);
};

const defaultLabel = (): string =>
  typeof location === "undefined" ? "spice app" : location.href;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

interface FamilyValue {
  readonly kind: "store-family";
  readonly inspect: () => readonly {
    readonly key: string;
    readonly name: string;
  }[];
}

const isFamilyValue = (value: unknown): value is FamilyValue =>
  isRecord(value) &&
  value.kind === "store-family" &&
  typeof value.inspect === "function";

const statusOf = (value: unknown): string | null =>
  isRecord(value) && typeof value.status === "string" ? value.status : null;

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// What an app's `openLocation` gave back, as a failure for the panel (null when the open went through). Navigation
// answers with its open's outcome, `presented` or `dropped`, or `{ ok: false, reason }` for text it cannot parse.
const navigateFailure = (outcome: unknown, location: string): string | null => {
  if (outcome === "dropped") {
    return "the app dropped this open: a newer navigation or a guard stopped it";
  }
  if (isRecord(outcome) && outcome.ok === false) {
    const reason =
      typeof outcome.reason === "string" ? ` (${outcome.reason})` : "";
    return `"${location}" is not a location this app can open${reason}`;
  }
  return null;
};

const baseName = (target: DevtoolsTarget, id: number): string => {
  if (target.kind === "stores") {
    return `registry#${id}`;
  }
  return target.name;
};

const collectionOfTarget = {
  app: "apps",
  "derived-store": "stores",
  "rpc-edge": "edges",
  store: "stores",
  stores: "graphs",
} as const satisfies Record<DevtoolsTarget["kind"], Collection>;

const entryOf = (target: DevtoolsTarget, name: string): Entry => {
  switch (target.kind) {
    case "store": {
      return { kind: "store", name, target };
    }
    case "derived-store": {
      return { kind: "derived", name, target };
    }
    case "stores": {
      return { kind: "graph", name, target };
    }
    case "rpc-edge": {
      return { kind: "edge", name, target };
    }
    default: {
      return { kind: "app", name, target };
    }
  }
};

const storeRow = (
  entry: Extract<Entry, { kind: "store" }>,
  lastCommit: StoreCommit["kind"] | null,
  ownListeners: number
): StoreRow => {
  const { store, family, subscribers } = entry.target;
  return {
    family,
    lastCommit,
    name: entry.name,
    status: family === "resource" ? statusOf(store.get()) : null,
    // The collector's own commit listener is not an app subscriber.
    subscribers: Math.max(0, subscribers() - ownListeners),
    version: store.version(),
  };
};

const derivedRow = (entry: Extract<Entry, { kind: "derived" }>): StoreRow => {
  const { target } = entry;
  const inspection = target.inspect();
  return {
    dependencies: [...target.dependencies()],
    family: "derived",
    lastCommit: inspection.lastCommit,
    name: entry.name,
    recomputes: inspection.recomputes,
    status: inspection.state,
    subscribers: inspection.subscribers,
    // Reading a stale derived store's version would recompute it; the panel must not change what it inspects.
    version: inspection.state === "computed" ? target.store.version() : null,
  };
};

const graphRow = (entry: Extract<Entry, { kind: "graph" }>): GraphRow => ({
  name: entry.name,
  stores: entry.target.declarations.map((declaration) => ({
    dependencies: [...declaration.dependencies],
    name: declaration.name,
    site: declarationSite(entry.target.declaredAt(declaration)),
  })),
});

const edgeRow = (entry: Extract<Entry, { kind: "edge" }>): EdgeRow => ({
  methods: [...entry.target.methods],
  name: entry.name,
  role: entry.target.role,
});

const appRow = (
  entry: Extract<Entry, { kind: "app" }>,
  budget: number
): AppRow => {
  const { target } = entry;
  return {
    budgets: budgetsOf(target.budgets?.() ?? {}),
    canNavigate: target.openLocation !== undefined,
    entrypoints: (target.entrypoints?.() ?? []).map((entrypoint) => ({
      id: entrypoint.id,
      surface: entrypoint.surface ?? null,
    })),
    location: encodeValue(target.currentLocation(), { budget }).value,
    name: entry.name,
    tracesRenders: target.watchRenders !== undefined,
  };
};

export const startCollector = (options: CollectorOptions): Collector => {
  const { channel } = options;
  const hub = options.hub ?? attachDevtoolsHook();
  const schedule = options.schedule ?? defaultSchedule;
  const now = options.now ?? (() => performance.now());
  const valueBudget = options.valueBudget ?? 256 * 1024;
  const currentLabel = () => options.label ?? defaultLabel();
  let label = currentLabel();

  const entries = new Map<number, Entry>();
  // Names are unique per collection; a repeated name gets `#N`.
  const names = {
    apps: new Map<string, number>(),
    edges: new Map<string, number>(),
    graphs: new Map<string, number>(),
    stores: new Map<string, number>(),
  } satisfies Record<Exclude<Collection, "families">, Map<string, number>>;
  const lastCommits = new Map<number, StoreCommit["kind"]>();
  // Whether a named store's value is a family, read once (a holder's value is always a family).
  const familyHolders = new Map<number, boolean>();

  let watching = false;
  let measuring = false;
  const watchReleases = new Map<number, Unsubscribe>();
  const failedWatches = new Map<number, string>();
  const pendingCommits = new Map<string, StoreCommit>();
  const dirty = new Map<Collection, Set<string>>();
  let pendingMeasures: MeasureEntry[] = [];
  // Render events per app name, sent once per task like commits.
  const pendingRenders = new Map<string, RenderEvent[]>();
  let pendingRenderCount = 0;
  let flushScheduled = false;

  const send = (message: ProcessMessage) => channel.send(message);

  // The default label is the page URL, which changes as the app navigates. A navigation commits a store, so a
  // watching collector rereads it on every flush; back, forward and hash changes schedule one themselves.
  const syncLabel = () => {
    const next = currentLabel();
    if (next !== label) {
      label = next;
      send({ label, type: "label" });
    }
  };

  const uniqueName = (collection: keyof typeof names, base: string): string => {
    const taken = names[collection];
    let name = base;
    for (let n = 2; taken.has(name); n += 1) {
      name = `${base}#${n}`;
    }
    return name;
  };

  const entryNamed = (collection: keyof typeof names, name: string) => {
    const id = names[collection].get(name);
    return id === undefined ? undefined : entries.get(id);
  };

  const flush = () => {
    flushScheduled = false;
    if (!watching) {
      return;
    }
    syncLabel();
    if (pendingCommits.size > 0) {
      send({ commits: [...pendingCommits.values()], type: "store-commits" });
      pendingCommits.clear();
    }
    if (pendingMeasures.length > 0) {
      send({ entries: pendingMeasures, type: "measures" });
      pendingMeasures = [];
    }
    // Patches first: a render batch can name an app the panel has not heard of yet.
    if (dirty.size > 0) {
      send({ patch: takePatch(), type: "snapshot-patch" });
    }
    for (const [app, events] of pendingRenders) {
      send({ app, events, type: "renders" });
    }
    pendingRenders.clear();
    pendingRenderCount = 0;
  };

  const scheduleFlush = () => {
    if (!flushScheduled) {
      flushScheduled = true;
      schedule(flush);
    }
  };

  const markDirty = (collection: Collection, name: string) => {
    let dirtyNames = dirty.get(collection);
    if (dirtyNames === undefined) {
      dirtyNames = new Set();
      dirty.set(collection, dirtyNames);
    }
    dirtyNames.add(name);
    scheduleFlush();
  };

  const holdsFamily = (id: number, entry: Entry): boolean => {
    if (entry.kind !== "store" || entry.target.family !== "named") {
      return false;
    }
    let holds = familyHolders.get(id);
    if (holds === undefined) {
      holds = isFamilyValue(entry.target.store.get());
      familyHolders.set(id, holds);
    }
    return holds;
  };

  const storeRowOf = (id: number, entry: Extract<Entry, { kind: "store" }>) =>
    storeRow(entry, lastCommits.get(id) ?? null, hub.isTapped(id) ? 1 : 0);

  const familyRowFor = (entry: Entry | undefined): FamilyRow | null => {
    if (entry?.kind !== "store" || entry.target.family !== "named") {
      return null;
    }
    const value = entry.target.store.get();
    return isFamilyValue(value)
      ? {
          members: value.inspect().map(({ key, name }) => ({ key, name })),
          name: entry.name,
        }
      : null;
  };

  const rowReaders: {
    readonly [C in Collection]: (name: string) => Snapshot[C][number] | null;
  } = {
    apps: (name) => {
      const entry = entryNamed("apps", name);
      return entry?.kind === "app" ? appRow(entry, valueBudget) : null;
    },
    edges: (name) => {
      const entry = entryNamed("edges", name);
      return entry?.kind === "edge" ? edgeRow(entry) : null;
    },
    families: (name) => familyRowFor(entryNamed("stores", name)),
    graphs: (name) => {
      const entry = entryNamed("graphs", name);
      return entry?.kind === "graph" ? graphRow(entry) : null;
    },
    stores: (name) => {
      const id = names.stores.get(name);
      const entry = id === undefined ? undefined : entries.get(id);
      if (entry?.kind === "derived") {
        return derivedRow(entry);
      }
      return entry?.kind === "store" && id !== undefined
        ? storeRowOf(id, entry)
        : null;
    },
  };

  const patchOf = <C extends Collection>(
    collection: C,
    dirtyNames: ReadonlySet<string>
  ): RowPatch<Snapshot[C][number]> => {
    const set: Snapshot[C][number][] = [];
    const remove: string[] = [];
    for (const name of dirtyNames) {
      const row = rowReaders[collection](name);
      if (row === null) {
        remove.push(name);
      } else {
        set.push(row);
      }
    }
    return { remove, set };
  };

  const takePatch = (): SnapshotPatch => {
    const patch = Object.fromEntries(
      Array.from(dirty, ([collection, dirtyNames]) => [
        collection,
        patchOf(collection, dirtyNames),
      ])
    ) satisfies Record<string, RowPatch<unknown>> as SnapshotPatch;
    dirty.clear();
    return patch;
  };

  const snapshot = (): Snapshot => {
    const stores: StoreRow[] = [];
    const families: FamilyRow[] = [];
    const graphs: GraphRow[] = [];
    const edges: EdgeRow[] = [];
    const apps: AppRow[] = [];
    for (const [id, entry] of entries) {
      switch (entry.kind) {
        case "store": {
          stores.push(storeRowOf(id, entry));
          const family = familyRowFor(entry);
          if (family !== null) {
            families.push(family);
          }
          break;
        }
        case "derived": {
          stores.push(derivedRow(entry));
          break;
        }
        case "graph": {
          graphs.push(graphRow(entry));
          break;
        }
        case "edge": {
          edges.push(edgeRow(entry));
          break;
        }
        default: {
          apps.push(appRow(entry, valueBudget));
        }
      }
    }
    const warnings = [
      ...(hub.mode === "late"
        ? [
            "The devtools hook was installed after the app started: stores created before it are missing. Import @usespice/devtools/install before the app.",
          ]
        : []),
      ...failedWatches.values(),
    ];
    return { apps, edges, families, graphs, stores, warnings };
  };

  const watchLocation = (
    id: number,
    entry: Extract<Entry, { kind: "app" }>
  ) => {
    const app = entry.target;
    const watch = app.watchLocation;
    return watch === undefined
      ? null
      : hub.tap<undefined>(
          id,
          (emit) => watch.call(app, () => emit(undefined)),
          () => markDirty("apps", entry.name)
        );
  };

  const watchRenders = (id: number, entry: Extract<Entry, { kind: "app" }>) => {
    const app = entry.target;
    const watch = app.watchRenders;
    return watch === undefined
      ? null
      : hub.tap<unknown>(
          `renders:${id}`,
          (emit) => watch.call(app, emit),
          (reported) => {
            const event = asRenderEvent(reported);
            if (event === null || pendingRenderCount >= maxPendingRenders) {
              return;
            }
            const events = pendingRenders.get(entry.name) ?? [];
            events.push(event);
            pendingRenders.set(entry.name, events);
            pendingRenderCount += 1;
            scheduleFlush();
          }
        );
  };

  // What watching an entry listens to. Only commits mark rows: subscriber counts have no event (panels `refresh`).
  const watchEntry = (id: number, entry: Entry): Unsubscribe | null => {
    switch (entry.kind) {
      case "store": {
        const { store } = entry.target;
        return hub.tap<Commit>(
          id,
          (emit) => store.holdCommits(emit),
          (commit) => {
            lastCommits.set(id, commit.kind);
            pendingCommits.set(entry.name, {
              kind: commit.kind,
              name: entry.name,
              version: commit.version,
            });
            markDirty("stores", entry.name);
            if (holdsFamily(id, entry)) {
              markDirty("families", entry.name);
            }
          }
        );
      }
      case "derived": {
        // Not `holdCommits`: holding a derived store switches it to eager recomputes.
        return entry.target.watchRecomputes(() =>
          markDirty("stores", entry.name)
        );
      }
      case "app": {
        const stopLocation = watchLocation(id, entry);
        let stopRenders: Unsubscribe | null = null;
        try {
          stopRenders = watchRenders(id, entry);
        } catch (error) {
          stopLocation?.();
          throw error;
        }
        return () => {
          stopLocation?.();
          stopRenders?.();
        };
      }
      default: {
        return null;
      }
    }
  };

  // A target whose watch throws is left unwatched and named in the snapshot's warnings; the rest keep working.
  const startWatching = (id: number, entry: Entry) => {
    try {
      const release = watchEntry(id, entry);
      if (release !== null) {
        watchReleases.set(id, release);
      }
      failedWatches.delete(id);
    } catch (error) {
      failedWatches.set(
        id,
        `Devtools could not watch ${entry.kind} "${entry.name}": ${errorText(error)}`
      );
    }
  };

  const stopWatching = (id: number) => {
    watchReleases.get(id)?.();
    watchReleases.delete(id);
    failedWatches.delete(id);
  };

  const markEntry = (id: number, entry: Entry) => {
    markDirty(collectionOf[entry.kind], entry.name);
    if (holdsFamily(id, entry)) {
      markDirty("families", entry.name);
    }
  };

  const detachHub = hub.attach({
    added: (id, target) => {
      const collection = collectionOfTarget[target.kind];
      const name = uniqueName(collection, baseName(target, id));
      const entry = entryOf(target, name);
      entries.set(id, entry);
      names[collection].set(name, id);
      if (watching) {
        startWatching(id, entry);
        markEntry(id, entry);
      }
    },
    removed: (id) => {
      const entry = entries.get(id);
      if (entry === undefined) {
        return;
      }
      stopWatching(id);
      entries.delete(id);
      lastCommits.delete(id);
      familyHolders.delete(id);
      names[collectionOf[entry.kind]].delete(entry.name);
      if (watching) {
        markEntry(id, entry);
      }
    },
  });

  // Moves that commit no store (back and forward elsewhere, hash links) still change the default label.
  let stopFollowingPage: (() => void) | null = null;
  const followPage = () => {
    if (options.label !== undefined || typeof window === "undefined") {
      return null;
    }
    const pageEvents = ["popstate", "hashchange"] as const;
    for (const type of pageEvents) {
      window.addEventListener(type, scheduleFlush);
    }
    return () => {
      for (const type of pageEvents) {
        window.removeEventListener(type, scheduleFlush);
      }
    };
  };

  const setWatching = (next: boolean) => {
    if (next && !watching) {
      for (const [id, entry] of entries) {
        startWatching(id, entry);
      }
      stopFollowingPage = followPage();
    }
    if (!next) {
      for (const id of watchReleases.keys()) {
        stopWatching(id);
      }
      stopFollowingPage?.();
      stopFollowingPage = null;
      pendingCommits.clear();
      pendingMeasures = [];
      pendingRenders.clear();
      pendingRenderCount = 0;
      dirty.clear();
    }
    watching = next;
  };

  const readStore = (id: number, name: string) => {
    const entry = entryNamed("stores", name);
    if (entry?.kind === "store") {
      const encoded = encodeValue(entry.target.store.get(), {
        budget: valueBudget,
      });
      send({
        id,
        name,
        stale: false,
        type: "store-value",
        version: entry.target.store.version(),
        ...encoded,
      });
      return;
    }
    if (entry?.kind === "derived") {
      // The last computed value, without recomputing: `stale` says whether it is behind its dependencies.
      const inspection = entry.target.inspect();
      const stale = inspection.state === "stale";
      send({
        id,
        name,
        stale,
        type: "store-value",
        version: stale ? -1 : entry.target.store.version(),
        ...encodeValue(inspection.value, { budget: valueBudget }),
      });
      return;
    }
    send({ id, name, type: "store-missing" });
  };

  const navigate = async (id: number, appName: string, location: string) => {
    const entry = entryNamed("apps", appName);
    const open = entry?.kind === "app" ? entry.target.openLocation : undefined;
    if (open === undefined) {
      send({
        error: `no app "${appName}" that can navigate`,
        id,
        ok: false,
        type: "navigate-result",
      });
      return;
    }
    try {
      const error = navigateFailure(await open(location), location);
      send({ error, id, ok: error === null, type: "navigate-result" });
    } catch (error) {
      send({ error: errorText(error), id, ok: false, type: "navigate-result" });
    }
  };

  const hello = () => {
    label = currentLabel();
    send({
      hookMode: hub.mode,
      label,
      protocol: protocolVersion,
      type: "hello",
    });
  };

  const handle = (message: PanelMessage) => {
    switch (message.type) {
      case "connect": {
        hello();
        return;
      }
      case "watch": {
        measuring = message.watching && message.measuring;
        setWatching(message.watching);
        if (watching) {
          syncLabel();
          send({ snapshot: snapshot(), type: "snapshot" });
        }
        return;
      }
      case "refresh": {
        if (watching) {
          syncLabel();
          dirty.clear();
          send({ snapshot: snapshot(), type: "snapshot" });
        }
        return;
      }
      case "read-store": {
        readStore(message.id, message.name);
        return;
      }
      default: {
        void navigate(message.id, message.app, message.location);
      }
    }
  };

  const stopListening = channel.listen((message) => {
    if (isPanelMessage(message)) {
      handle(message);
    }
  });
  hello();

  return {
    measures: {
      now,
      record: (entry) => {
        if (measuring && pendingMeasures.length < maxPendingMeasures) {
          pendingMeasures.push(entry);
          scheduleFlush();
        }
      },
    },
    stop: () => {
      setWatching(false);
      stopListening();
      detachHub();
    },
  };
};

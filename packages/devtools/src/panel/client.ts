// The panel side of the protocol: connects to a collector and keeps what it reported in one Spice store.
import { createStore } from "@usespice/core";
import type { MeasureEntry, ReadableStore } from "@usespice/core";

import type { DevtoolsChannel } from "@/channel/channel";
import type { EncodedValue } from "@/collector/encode";
import { emptyRenders, withRenderEvents } from "@/panel/renders";
import type { AppRenders } from "@/panel/renders";
import { applyPatch, emptySnapshot, isProcessMessage } from "@/protocol";
import type {
  HookMode,
  PanelMessage,
  ProcessMessage,
  Snapshot,
} from "@/protocol";

export interface PublishStats {
  readonly count: number;
  readonly totalMs: number;
  readonly maxMs: number;
}

export interface PanelState {
  readonly connection: {
    readonly label: string;
    readonly hookMode: HookMode;
  } | null;
  readonly watching: boolean;
  readonly measuring: boolean;
  readonly snapshot: Snapshot;
  /** When each store last committed (panel clock), for highlighting fresh rows. */
  readonly committedAt: ReadonlyMap<string, number>;
  readonly publish: ReadonlyMap<string, PublishStats>;
  /** Render timings by app name, collected while watching. */
  readonly renders: ReadonlyMap<string, AppRenders>;
}

export interface StoreValue {
  readonly name: string;
  readonly version: number;
  readonly stale: boolean;
  readonly value: EncodedValue;
  readonly truncated: boolean;
}

export interface PanelClient {
  readonly state: ReadableStore<PanelState>;
  readonly setWatching: (watching: boolean) => void;
  readonly setMeasuring: (measuring: boolean) => void;
  readonly refresh: () => void;
  /** Forgets the render timings collected so far. */
  readonly clearRenders: () => void;
  /** Null when the store is gone. */
  readonly readStore: (name: string) => Promise<StoreValue | null>;
  readonly navigate: (app: string, location: string) => Promise<void>;
  readonly close: () => void;
}

export interface PanelClientOptions {
  /** Start watching as soon as the collector answers. */
  readonly watch?: boolean;
  /** How often to ask for a fresh snapshot while watching (subscriber counts change without commits). */
  readonly refreshMs?: number;
}

const requestTimeoutMs = 5000;
const connectRetryMs = 1000;

const initialState: PanelState = {
  committedAt: new Map(),
  connection: null,
  measuring: false,
  publish: new Map(),
  renders: new Map(),
  snapshot: emptySnapshot,
  watching: false,
};

const withPublishes = (
  publish: ReadonlyMap<string, PublishStats>,
  entries: readonly MeasureEntry[]
): ReadonlyMap<string, PublishStats> => {
  const next = new Map(publish);
  for (const { detail, durationMs } of entries) {
    if (detail.kind === "publish") {
      const stats = next.get(detail.store) ?? {
        count: 0,
        maxMs: 0,
        totalMs: 0,
      };
      next.set(detail.store, {
        count: stats.count + 1,
        maxMs: Math.max(stats.maxMs, durationMs),
        totalMs: stats.totalMs + durationMs,
      });
    }
  }
  return next;
};

const withoutShowing = (
  renders: ReadonlyMap<string, AppRenders>
): ReadonlyMap<string, AppRenders> =>
  new Map(
    Array.from(renders, ([app, appRenders]) => [
      app,
      { ...appRenders, showing: new Map() },
    ])
  );

/** The replies that answer a request, matched by id. */
type Reply = Extract<
  ProcessMessage,
  { readonly type: "store-value" | "store-missing" | "navigate-result" }
>;

export const createPanelClient = (
  channel: DevtoolsChannel<PanelMessage>,
  options: PanelClientOptions = {}
): PanelClient => {
  const state = createStore<PanelState>({
    ...initialState,
    watching: options.watch ?? true,
  });
  const update = (change: (previous: PanelState) => PanelState) =>
    state.update(change);
  const pending = new Map<number, (reply: Reply) => void>();
  let nextId = 0;
  let connectTimer: ReturnType<typeof setInterval> | null = null;
  let refreshTimer: ReturnType<typeof setInterval> | null = null;

  const sendWatch = () => {
    const { measuring, watching } = state.get();
    channel.send({ measuring, type: "watch", watching });
  };

  const stopRefreshing = () => {
    if (refreshTimer !== null) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  };

  const syncRefreshing = () => {
    stopRefreshing();
    const { connection, watching } = state.get();
    if (watching && connection !== null && options.refreshMs !== 0) {
      refreshTimer = setInterval(
        () => channel.send({ type: "refresh" }),
        options.refreshMs ?? 2000
      );
    }
  };

  const receive = (message: ProcessMessage) => {
    switch (message.type) {
      case "hello": {
        // A collector (re)started: a reload loses its watch, so say it again.
        if (connectTimer !== null) {
          clearInterval(connectTimer);
          connectTimer = null;
        }
        update((previous) => ({
          ...previous,
          committedAt: new Map(),
          connection: { hookMode: message.hookMode, label: message.label },
          renders: new Map(),
          snapshot: emptySnapshot,
        }));
        sendWatch();
        syncRefreshing();
        return;
      }
      case "label": {
        update((previous) =>
          previous.connection === null
            ? previous
            : {
                ...previous,
                connection: { ...previous.connection, label: message.label },
              }
        );
        return;
      }
      case "snapshot": {
        update((previous) => ({ ...previous, snapshot: message.snapshot }));
        return;
      }
      case "snapshot-patch": {
        update((previous) => ({
          ...previous,
          snapshot: applyPatch(previous.snapshot, message.patch),
        }));
        return;
      }
      case "store-commits": {
        const at = performance.now();
        update((previous) => {
          const committedAt = new Map(previous.committedAt);
          for (const commit of message.commits) {
            committedAt.set(commit.name, at);
          }
          return { ...previous, committedAt };
        });
        return;
      }
      case "renders": {
        update((previous) => {
          const folded = withRenderEvents(
            previous.renders.get(message.app) ?? emptyRenders,
            message.events
          );
          return {
            ...previous,
            renders: new Map([...previous.renders, [message.app, folded]]),
          };
        });
        return;
      }
      case "measures": {
        update((previous) => ({
          ...previous,
          publish: withPublishes(previous.publish, message.entries),
        }));
        return;
      }
      default: {
        const settle = pending.get(message.id);
        pending.delete(message.id);
        settle?.(message);
      }
    }
  };

  const stopListening = channel.listen((message) => {
    if (isProcessMessage(message)) {
      receive(message);
    }
  });

  // The collector may start after the panel (a standalone panel opened first): keep asking until it answers.
  channel.send({ type: "connect" });
  connectTimer = setInterval(
    () => channel.send({ type: "connect" }),
    connectRetryMs
  );

  const ask = (message: (id: number) => PanelMessage): Promise<Reply> => {
    nextId += 1;
    const id = nextId;
    const { promise, reject, resolve } = Promise.withResolvers<Reply>();
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("the app did not answer"));
    }, requestTimeoutMs);
    pending.set(id, (reply) => {
      clearTimeout(timer);
      resolve(reply);
    });
    channel.send(message(id));
    return promise;
  };

  return {
    clearRenders: () =>
      update((previous) => ({ ...previous, renders: new Map() })),
    close: () => {
      if (state.get().watching) {
        channel.send({ measuring: false, type: "watch", watching: false });
      }
      if (connectTimer !== null) {
        clearInterval(connectTimer);
      }
      stopRefreshing();
      stopListening();
      channel.close();
    },
    navigate: async (app, location) => {
      const reply = await ask((id) => ({
        app,
        id,
        location,
        type: "navigate",
      }));
      if (reply.type !== "navigate-result" || !reply.ok) {
        throw new Error(
          (reply.type === "navigate-result" ? reply.error : null) ??
            "navigation failed"
        );
      }
    },
    readStore: async (name) => {
      const reply = await ask((id) => ({ id, name, type: "read-store" }));
      if (reply.type !== "store-value") {
        return null;
      }
      const { stale, truncated, value, version } = reply;
      return { name, stale, truncated, value, version };
    },
    refresh: () => channel.send({ type: "refresh" }),
    setMeasuring: (measuring) => {
      update((previous) => ({ ...previous, measuring }));
      sendWatch();
    },
    setWatching: (watching) => {
      update((previous) => ({
        ...previous,
        // Dismissals sent while paused are lost, so a fallback seen before the pause cannot be trusted as still up.
        renders: watching ? withoutShowing(previous.renders) : previous.renders,
        watching,
      }));
      sendWatch();
      syncRefreshing();
    },
    state,
  };
};

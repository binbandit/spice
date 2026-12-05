// The page side of the agent bridge: a collector whose panel is the bridge, reached over a WebSocket.
import { bridgeGlobal } from "@/brand";
import type { DevtoolsChannel } from "@/channel/channel";
import { startCollector } from "@/collector/collector";
import type { Collector, CollectorOptions } from "@/collector/collector";
import type { PanelMessage, ProcessMessage } from "@/protocol";

export interface BridgeEndpoint {
  readonly url: string;
  readonly token: string;
}

export interface BridgeConnection {
  readonly collector: Collector;
  readonly close: () => void;
}

export interface ConnectBridgeOptions extends Omit<
  CollectorOptions,
  "channel"
> {
  /** Defaults to what the Vite plugin injected. */
  readonly endpoint?: BridgeEndpoint;
  readonly WebSocket?: typeof WebSocket;
}

const retryMs = [500, 1000, 2000, 5000, 10_000] as const;

const injectedEndpoint = (): BridgeEndpoint | null => {
  const value: unknown = Reflect.get(globalThis, bridgeGlobal);
  return typeof value === "object" &&
    value !== null &&
    "url" in value &&
    "token" in value &&
    typeof value.url === "string" &&
    typeof value.token === "string"
    ? { token: value.token, url: value.url }
    : null;
};

// When the bridge goes away the collector hears an unwatch, so it stops working for a panel that is gone.
const unwatch: PanelMessage = {
  measuring: false,
  type: "watch",
  watching: false,
};

const webSocketChannel = (
  endpoint: BridgeEndpoint,
  Socket: typeof WebSocket
): DevtoolsChannel<ProcessMessage> => {
  const listeners = new Set<(message: unknown) => void>();
  let socket: WebSocket | null = null;
  let attempt = 0;
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  // A page in the back/forward cache is frozen and cannot answer, so it leaves the bridge until it is shown again.
  let hidden = false;

  const deliver = (message: unknown) => {
    for (const listener of listeners) {
      listener(message);
    }
  };

  const open = () => {
    const url = new URL(endpoint.url);
    url.searchParams.set("token", endpoint.token);
    const next = new Socket(url);
    socket = next;
    next.addEventListener("open", () => {
      attempt = 0;
    });
    next.addEventListener("message", (event) => {
      if (typeof event.data !== "string") {
        return;
      }
      try {
        deliver(JSON.parse(event.data));
      } catch {
        // Not ours to interpret: the bridge only sends JSON.
      }
    });
    next.addEventListener("close", () => {
      // A socket closed on hide may report it after the page came back and opened its successor.
      if (socket !== next) {
        return;
      }
      socket = null;
      deliver(unwatch);
      if (!(closed || hidden)) {
        retry = setTimeout(
          open,
          retryMs[Math.min(attempt, retryMs.length - 1)]
        );
        attempt += 1;
      }
    });
  };
  const stopRetrying = () => {
    if (retry !== null) {
      clearTimeout(retry);
      retry = null;
    }
  };

  const onHide = () => {
    hidden = true;
    stopRetrying();
    const current = socket;
    socket = null;
    deliver(unwatch);
    current?.close();
  };
  const onShow = (event: PageTransitionEvent) => {
    if (event.persisted && hidden && !closed) {
      hidden = false;
      attempt = 0;
      open();
    }
  };
  const pageEvents = typeof addEventListener === "function";
  if (pageEvents) {
    addEventListener("pagehide", onHide);
    addEventListener("pageshow", onShow);
  }
  open();

  return {
    close: () => {
      closed = true;
      stopRetrying();
      if (pageEvents) {
        removeEventListener("pagehide", onHide);
        removeEventListener("pageshow", onShow);
      }
      socket?.close();
      listeners.clear();
    },
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send: (message) => {
      // Nothing is queued while disconnected: on (re)connect the bridge asks for a fresh hello and snapshot.
      if (socket?.readyState === Socket.OPEN) {
        socket.send(JSON.stringify(message));
      }
    },
  };
};

/**
 * Lets coding agents inspect this page through a running bridge (`spice-devtools serve`, or the Vite plugin).
 * Returns null when no endpoint is configured, so it is safe to call unconditionally in development.
 */
export const connectBridge = (
  options: ConnectBridgeOptions = {}
): BridgeConnection | null => {
  const endpoint = options.endpoint ?? injectedEndpoint();
  if (endpoint === null) {
    return null;
  }
  const { WebSocket: Socket = WebSocket, ...collectorOptions } = options;
  const channel = webSocketChannel(endpoint, Socket);
  const collector = startCollector({ ...collectorOptions, channel });
  return {
    close: () => {
      collector.stop();
      channel.close();
    },
    collector,
  };
};

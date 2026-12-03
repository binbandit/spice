import { Channel, invoke } from "@tauri-apps/api/core";
import { createFrameClient } from "@usespice/transport-frames";
import type {
  Batching,
  FrameClient,
  FrameLink,
} from "@usespice/transport-frames";

import { DEFAULT_PLUGIN } from "@/brand";

/** The two parts of `@tauri-apps/api/core` the transport uses. Tests pass a fake core. */
export interface TauriIpc {
  readonly invoke: (
    command: string,
    args: Record<string, unknown>
  ) => Promise<unknown>;
  readonly Channel: new (onmessage: (message: unknown) => void) => unknown;
}

export interface TauriTransportOptions {
  /** Calls made in one task share one `post` by default (`"microtask"`). */
  readonly batching?: Batching;
  /** The Rust plugin's name: `spice-edge-tauri` registers `"spice"` (the default). */
  readonly plugin?: string;
  readonly ipc?: TauriIpc;
}

/**
 * Connects this webview to edges served by the Rust core (`spice-edge-tauri`). The webview hands the core one
 * `Channel`; calls go out through `plugin:<plugin>|post`, and replies and events come back on that channel,
 * in order, so a `watch` reply always lands before the pushes after it.
 */
export const connectTauri = async (
  options: TauriTransportOptions = {}
): Promise<FrameClient> => {
  const ipc = options.ipc ?? { Channel, invoke };
  const plugin = options.plugin ?? DEFAULT_PLUGIN;
  let receive: ((message: unknown) => void) | null = null;
  const port = new ipc.Channel((message) => {
    receive?.(message);
  });
  await ipc.invoke(`plugin:${plugin}|connect`, { port });

  const link: FrameLink = {
    listen: (handler) => {
      receive = handler;
      return () => {
        receive = null;
      };
    },
    send: async (message) => {
      await ipc.invoke(`plugin:${plugin}|post`, {
        frames: Array.isArray(message) ? message : [message],
      });
    },
  };
  return createFrameClient(link, { batching: options.batching ?? "microtask" });
};

import { createFrameServer, framesOf } from "@usespice/transport-frames";
import type { FrameLink } from "@usespice/transport-frames";
import { throughJson } from "@usespice/transport-frames/testing";

import { DEFAULT_PLUGIN } from "@/brand";
import type { TauriIpc } from "@/tauri";

/** Stands in for `Channel` from `@tauri-apps/api/core`: keeps the callback the core delivers to. */
export class FakeChannel {
  readonly receive: ((message: unknown) => void) | undefined;
  constructor(receive?: (message: unknown) => void) {
    this.receive = receive;
  }
}

/** Tauri rejects a failed `invoke` with the command's error string, not an `Error`. */
export const tauriRejection = (message: string): Promise<never> =>
  // oxlint-disable-next-line prefer-promise-reject-errors
  Promise.reject(message);

/**
 * A stand-in for the `spice-edge-tauri` plugin: `connect` keeps the webview's channel, `post` takes call frames
 * and refuses anything else, values cross as JSON, and channel messages arrive in order on a later task.
 */
export const fakeCore = <Sender>(sender: Sender) => {
  const server = createFrameServer<Sender>();
  const commands: string[] = [];
  const inbound: { receive?: (message: unknown) => void } = {};

  const connect = (port: unknown) => {
    if (!(port instanceof FakeChannel)) {
      return tauriRejection("connect needs a channel");
    }
    const link: FrameLink = {
      listen: (receive) => {
        inbound.receive = receive;
        return () => {
          delete inbound.receive;
        };
      },
      send: (message) => {
        const copy = throughJson(message);
        setTimeout(() => port.receive?.(copy), 0);
      },
    };
    server.connect(link, sender);
    return Promise.resolve(null);
  };

  const post = (frames: unknown) => {
    const calls = framesOf(throughJson(frames));
    if (calls.some((frame) => frame.k !== "call")) {
      return tauriRejection("expected call frames");
    }
    inbound.receive?.(calls);
    return Promise.resolve(null);
  };

  const ipc: TauriIpc = {
    Channel: FakeChannel,
    invoke: (command, args) => {
      commands.push(command);
      if (command === `plugin:${DEFAULT_PLUGIN}|connect`) {
        return connect(args.port);
      }
      if (command === `plugin:${DEFAULT_PLUGIN}|post`) {
        return post(args.frames);
      }
      return tauriRejection(`command ${command} not found`);
    },
  };
  return { commands, ipc, server };
};

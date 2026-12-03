import { mock } from "bun:test";

import { probeChannel } from "@usespice/rpc";
import type { ClientTransport, Envelope, ServerTransport } from "@usespice/rpc";

type Run<Sender> = (
  sender: Sender,
  payload: unknown
) => Promise<Envelope<unknown>>;

/** What `conformance/src/support/transport.ts` returns, so a real transport can stand in for it. */
export interface ConformanceWire<Sender> {
  readonly calls: { readonly channel: string; readonly payload: unknown }[];
  readonly client: ClientTransport;
  readonly handlers: Map<string, Run<Sender>>;
  readonly server: ServerTransport<Sender>;
  readonly missDetail: (channel: string) => string;
  readonly settle: () => Promise<void>;
}

export interface WireParts<Sender> {
  readonly client: ClientTransport;
  readonly server: ServerTransport<Sender>;
  readonly missDetail: (channel: string) => string;
  /** Defaults to a round trip on a channel nobody serves: on an ordered link, everything sent before it lands first. */
  readonly settle?: () => Promise<void>;
}

/** Logs calls and installed handlers the way the suite's memory wire does, around a real transport. */
export const conformanceWire = <Sender>(
  parts: WireParts<Sender>
): ConformanceWire<Sender> => {
  const calls: { readonly channel: string; readonly payload: unknown }[] = [];
  const handlers = new Map<string, Run<Sender>>();
  const roundTrip = async () => {
    try {
      await parts.client.invoke(probeChannel("conformance-settle"), "");
    } catch {
      // The miss is the point: its reply came back after everything sent before it.
    }
  };
  return {
    calls,
    client: {
      invoke: (channel, payload) => {
        calls.push({ channel, payload });
        return parts.client.invoke(channel, payload);
      },
      on: parts.client.on,
    },
    handlers,
    missDetail: parts.missDetail,
    server: {
      broadcast: parts.server.broadcast,
      handle: (channel, run) => {
        handlers.set(channel, run);
        parts.server.handle(channel, run);
      },
      removeHandler: (channel) => {
        handlers.delete(channel);
        parts.server.removeHandler(channel);
      },
    },
    settle: parts.settle ?? roundTrip,
  };
};

const suiteTransport = new URL(
  "../../../../conformance/src/support/transport.ts",
  import.meta.url
).pathname;

/**
 * Replaces the conformance suite's wire with `wire` for this test run. Call it from a `--preload` file, then
 * run `conformance/src/rpc` from the repository root.
 */
export const runConformanceOver = (
  wire: <Sender>(sender: Sender) => ConformanceWire<Sender>
): void => {
  mock.module(suiteTransport, () => ({ memoryTransport: wire }));
};

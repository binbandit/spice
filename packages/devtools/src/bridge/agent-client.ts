// What a coding agent (or the CLI) uses to talk to a running bridge.
import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  agentHello,
  agentProtocolVersion,
  createLineReader,
} from "@/bridge/agent-protocol";
import type {
  AgentEvent,
  AgentRequests,
  PageInfo,
} from "@/bridge/agent-protocol";
import { defaultStateDir, discoveryFile } from "@/bridge/server";
import type { Discovery } from "@/bridge/server";

export interface AgentClient {
  readonly pages: readonly PageInfo[];
  readonly request: <Channel extends keyof AgentRequests>(
    channel: Channel,
    payload: AgentRequests[Channel]
  ) => Promise<unknown>;
  readonly onEvent: (listener: (event: AgentEvent) => void) => () => void;
  /** Settles when the bridge closes the connection. */
  readonly closed: Promise<void>;
  readonly close: () => void;
}

export interface ConnectAgentOptions {
  readonly stateDir?: string;
  /** Skips reading `agent.json`. */
  readonly discovery?: Pick<Discovery, "socket" | "token">;
  readonly stores?: readonly string[];
}

/** The bridge refused a request (or the connection). */
export class AgentRequestError extends Error {
  override readonly name = "AgentRequestError";
}

export const readDiscovery = async (
  stateDir = defaultStateDir()
): Promise<Discovery> => {
  const file = path.join(stateDir, discoveryFile);
  try {
    return JSON.parse(await readFile(file, "utf-8")) as Discovery;
  } catch {
    throw new Error(
      `no bridge running: ${file} is missing (start one with the dev server or \`serve\`)`
    );
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isEvent = (
  value: Record<string, unknown>
): value is Record<string, unknown> & AgentEvent =>
  typeof value.event === "string";

type Settle = (reply: Record<string, unknown>) => void;

export const connectAgent = async (
  options: ConnectAgentOptions = {}
): Promise<AgentClient> => {
  const { socket: socketPath, token } =
    options.discovery ?? (await readDiscovery(options.stateDir));
  const read = createLineReader(64 * 1024 * 1024);
  // Replies by request id; `0` is the hello, which the bridge answers first and without an id.
  const pending = new Map<number, Settle>();
  const listeners = new Set<(event: AgentEvent) => void>();
  const closed = Promise.withResolvers<undefined>();
  let nextId = 0;

  const onMessage = (message: unknown) => {
    if (!isRecord(message)) {
      return;
    }
    if (isEvent(message)) {
      for (const listener of listeners) {
        listener(message);
      }
      return;
    }
    const id = pending.has(0) ? 0 : message.id;
    if (typeof id !== "number") {
      return;
    }
    const settle = pending.get(id);
    pending.delete(id);
    settle?.(message);
  };

  const socket = await Bun.connect({
    socket: {
      close: () => {
        for (const settle of pending.values()) {
          settle({ error: "bridge closed the connection", ok: false });
        }
        pending.clear();
        closed.resolve(undefined);
      },
      data: (_socket, chunk) => {
        for (const line of read(chunk).lines) {
          onMessage(JSON.parse(line));
        }
      },
    },
    unix: socketPath,
  });

  const exchange = (id: number, message: object) => {
    const reply = Promise.withResolvers<Record<string, unknown>>();
    pending.set(id, reply.resolve);
    socket.write(`${JSON.stringify(message)}\n`);
    return reply.promise;
  };

  const hello = await exchange(0, {
    hello: agentHello,
    protocol: agentProtocolVersion,
    token,
    ...(options.stores === undefined ? {} : { stores: options.stores }),
  });
  if (!Array.isArray(hello.pages)) {
    socket.end();
    throw new AgentRequestError(
      String(hello.error ?? "bridge refused the connection")
    );
  }

  return {
    close: () => socket.end(),
    closed: closed.promise,
    onEvent: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    pages: hello.pages as PageInfo[],
    request: async (channel, payload) => {
      nextId += 1;
      const reply = await exchange(nextId, { channel, id: nextId, payload });
      if (reply.ok !== true) {
        throw new AgentRequestError(String(reply.error));
      }
      return reply.result;
    },
  };
};

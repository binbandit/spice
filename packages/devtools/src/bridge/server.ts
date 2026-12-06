// The agent bridge (Bun): pages connect over a WebSocket, coding agents over a unix socket, both token-protected
// and local only. The bridge is the panel for every page, and watches them only while an agent is connected.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { ServerWebSocket, Socket } from "bun";

import { stateDirName } from "@/brand";
import {
  agentProtocolVersion,
  bridgeHello,
  createLineReader,
  gapEvent,
  globMatcher,
  isAgentHello,
  isAgentRequest,
} from "@/bridge/agent-protocol";
import type {
  AgentEvent,
  AgentReply,
  AgentRequest,
  PageInfo,
} from "@/bridge/agent-protocol";
import { applyPatch, isProcessMessage } from "@/protocol";
import type {
  HookMode,
  PanelMessage,
  ProcessMessage,
  Snapshot,
} from "@/protocol";

export interface BridgeOptions {
  /** Where `agent.json` (the discovery file agents read) goes. Defaults to `node_modules/.cache/<name>` in cwd. */
  readonly stateDir?: string;
  /** WebSocket port for pages; 0 picks a free one. */
  readonly port?: number;
  readonly label?: string;
  /** Page origins allowed to connect, beyond localhost ones. */
  readonly allowOrigin?: (origin: string) => boolean;
  readonly maxLineBytes?: number;
  /** Past this many unsent bytes to one agent, events are dropped and reported as a gap. */
  readonly maxQueuedBytes?: number;
  /** How long a request waits for a page to answer. */
  readonly requestTimeoutMs?: number;
}

export interface Discovery {
  readonly version: 1;
  readonly socket: string;
  readonly url: string;
  readonly token: string;
  readonly pid: number;
  readonly label: string;
}

export interface Bridge extends Discovery {
  readonly discoveryPath: string;
  readonly stop: () => Promise<void>;
}

export const defaultStateDir = (cwd = process.cwd()): string =>
  path.join(cwd, "node_modules", ".cache", stateDirName);

export const discoveryFile = "agent.json";

const localHosts = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const helloTimeoutMs = 5000;

const tokensEqual = (given: string, expected: string): boolean => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

const isLocalOrigin = (origin: string): boolean => {
  try {
    return localHosts.has(new URL(origin).hostname);
  } catch {
    return false;
  }
};

interface PageData {
  readonly kind: "page";
  id: string;
}

interface Page {
  readonly id: string;
  readonly ws: ServerWebSocket<PageData>;
  label: string;
  hookMode: HookMode | null;
  snapshot: Snapshot | null;
  readonly snapshotWaiters: Set<() => void>;
  readonly pending: Map<number, (message: ProcessMessage) => void>;
}

interface Agent {
  authed: boolean;
  wantsCommits: ((name: string) => boolean) | null;
  readonly read: ReturnType<typeof createLineReader>;
  queued: Uint8Array[];
  queuedBytes: number;
  dropped: number;
  helloTimer: ReturnType<typeof setTimeout> | null;
}

/** A request the agent got wrong (or a page that did not answer): its message goes back as the reply's error. */
class RequestError extends Error {
  override readonly name = "RequestError";
}

const stringField = (
  payload: Record<string, unknown>,
  field: string
): string => {
  const value = payload[field];
  if (typeof value !== "string") {
    throw new RequestError(`payload.${field} must be a string`);
  }
  return value;
};

export const startBridge = async (
  options: BridgeOptions = {}
): Promise<Bridge> => {
  const stateDir = options.stateDir ?? defaultStateDir();
  const maxLineBytes = options.maxLineBytes ?? 1024 * 1024;
  const maxQueuedBytes = options.maxQueuedBytes ?? 4 * 1024 * 1024;
  const requestTimeoutMs = options.requestTimeoutMs ?? 5000;
  const label = options.label ?? process.cwd();
  const token = randomBytes(32).toString("base64url");
  const socketPath = path.join(
    tmpdir(),
    `${stateDirName}-${process.pid}-${randomBytes(4).toString("hex")}.sock`
  );
  const encoder = new TextEncoder();

  const pages = new Map<string, Page>();
  const agents = new Map<Socket<undefined>, Agent>();
  let nextPage = 0;
  let nextRequest = 0;

  const authedAgents = () =>
    [...agents.values()].filter((agent) => agent.authed).length;
  const pageInfo = (page: Page): PageInfo => ({
    hookMode: page.hookMode,
    id: page.id,
    label: page.label,
  });

  // ---- agent output, with backpressure ----

  const writeQueued = (socket: Socket<undefined>, agent: Agent) => {
    while (agent.queued.length > 0) {
      const [chunk] = agent.queued;
      if (chunk === undefined) {
        break;
      }
      const written = socket.write(chunk);
      agent.queuedBytes -= written;
      if (written < chunk.length) {
        agent.queued[0] = chunk.subarray(written);
        return;
      }
      agent.queued.shift();
    }
    if (agent.dropped > 0) {
      const { dropped } = agent;
      agent.dropped = 0;
      enqueue(socket, agent, { dropped, event: gapEvent });
    }
  };

  const enqueue = (
    socket: Socket<undefined>,
    agent: Agent,
    message: AgentReply | AgentEvent | object
  ) => {
    const bytes = encoder.encode(`${JSON.stringify(message)}\n`);
    agent.queued.push(bytes);
    agent.queuedBytes += bytes.length;
    writeQueued(socket, agent);
  };

  const sendEvent = (
    socket: Socket<undefined>,
    agent: Agent,
    event: AgentEvent
  ) => {
    if (agent.queuedBytes > maxQueuedBytes) {
      agent.dropped += 1;
      return;
    }
    enqueue(socket, agent, event);
  };

  const broadcast = (event: AgentEvent) => {
    for (const [socket, agent] of agents) {
      if (agent.authed) {
        sendEvent(socket, agent, event);
      }
    }
  };

  // ---- pages ----

  const sendToPage = (page: Page, message: PanelMessage) => {
    page.ws.send(JSON.stringify(message));
  };

  const syncWatching = () => {
    const watching = authedAgents() > 0;
    for (const page of pages.values()) {
      if (!watching) {
        page.snapshot = null;
      }
      sendToPage(page, { measuring: false, type: "watch", watching });
    }
  };

  const onPageMessage = (page: Page, message: ProcessMessage) => {
    switch (message.type) {
      case "hello": {
        page.label = message.label;
        page.hookMode = message.hookMode;
        page.snapshot = null;
        // A reloaded page lost its watch.
        if (authedAgents() > 0) {
          sendToPage(page, { measuring: false, type: "watch", watching: true });
        }
        return;
      }
      case "label": {
        page.label = message.label;
        return;
      }
      case "snapshot": {
        page.snapshot = message.snapshot;
        for (const wake of page.snapshotWaiters) {
          wake();
        }
        page.snapshotWaiters.clear();
        return;
      }
      case "snapshot-patch": {
        if (page.snapshot !== null) {
          page.snapshot = applyPatch(page.snapshot, message.patch);
        }
        return;
      }
      case "store-commits": {
        for (const [socket, agent] of agents) {
          const commits =
            agent.wantsCommits === null
              ? []
              : message.commits.filter((commit) =>
                  agent.wantsCommits?.(commit.name)
                );
          if (agent.authed && commits.length > 0) {
            sendEvent(socket, agent, {
              commits,
              event: "store-commits",
              page: page.id,
            });
          }
        }
        break;
      }
      // Timings are for panels; agents read snapshots and commits.
      case "measures":
      case "renders": {
        break;
      }
      default: {
        const settle = page.pending.get(message.id);
        page.pending.delete(message.id);
        settle?.(message);
      }
    }
  };

  const ask = (
    page: Page,
    build: (id: number) => PanelMessage
  ): Promise<ProcessMessage> => {
    nextRequest += 1;
    const id = nextRequest;
    const { promise, reject, resolve } =
      Promise.withResolvers<ProcessMessage>();
    const timer = setTimeout(() => {
      page.pending.delete(id);
      reject(new RequestError(`page ${page.id} did not answer`));
    }, requestTimeoutMs);
    page.pending.set(id, (message) => {
      clearTimeout(timer);
      resolve(message);
    });
    sendToPage(page, build(id));
    return promise;
  };

  const snapshotOf = (page: Page): Promise<Snapshot> => {
    if (page.snapshot !== null) {
      return Promise.resolve(page.snapshot);
    }
    const { promise, reject, resolve } = Promise.withResolvers<Snapshot>();
    const wake = () => {
      clearTimeout(timer);
      if (page.snapshot === null) {
        reject(new RequestError(`page ${page.id} sent no snapshot`));
      } else {
        resolve(page.snapshot);
      }
    };
    const timer = setTimeout(() => {
      page.snapshotWaiters.delete(wake);
      reject(new RequestError(`page ${page.id} sent no snapshot`));
    }, requestTimeoutMs);
    page.snapshotWaiters.add(wake);
    return promise;
  };

  const pageFor = (payload: Record<string, unknown>): Page => {
    const { page: id } = payload;
    if (typeof id === "string") {
      const page = pages.get(id);
      if (page === undefined) {
        throw new RequestError(`no page "${id}"`);
      }
      return page;
    }
    const [only, ...rest] = pages.values();
    if (only === undefined) {
      throw new RequestError("no page is connected");
    }
    if (rest.length > 0) {
      throw new RequestError(
        `several pages are connected; pass one of: ${[...pages.keys()].join(", ")}`
      );
    }
    return only;
  };

  const answer = async (
    agent: Agent,
    request: AgentRequest
  ): Promise<unknown> => {
    const payload = request.payload ?? {};
    switch (request.channel) {
      case "pages": {
        return [...pages.values()].map(pageInfo);
      }
      case "snapshot": {
        return await snapshotOf(pageFor(payload));
      }
      case "stores": {
        const { stores } = await snapshotOf(pageFor(payload));
        const { glob } = payload;
        if (typeof glob !== "string") {
          return stores;
        }
        const matches = globMatcher([glob]);
        return stores.filter((row) => matches(row.name));
      }
      case "read-store": {
        const name = stringField(payload, "name");
        const reply = await ask(pageFor(payload), (id) => ({
          id,
          name,
          type: "read-store",
        }));
        if (reply.type !== "store-value") {
          throw new RequestError(`no store "${name}"`);
        }
        const { id: _id, type: _type, ...value } = reply;
        return value;
      }
      case "navigate": {
        const app = stringField(payload, "app");
        const location = stringField(payload, "location");
        const reply = await ask(pageFor(payload), (id) => ({
          app,
          id,
          location,
          type: "navigate",
        }));
        if (reply.type !== "navigate-result" || !reply.ok) {
          throw new RequestError(
            reply.type === "navigate-result"
              ? (reply.error ?? "navigation failed")
              : "navigation failed"
          );
        }
        return { ok: true };
      }
      default: {
        const { stores } = payload;
        if (
          !Array.isArray(stores) ||
          !stores.every((glob) => typeof glob === "string")
        ) {
          throw new RequestError("payload.stores must be a list of globs");
        }
        agent.wantsCommits = stores.length === 0 ? null : globMatcher(stores);
        return { stores };
      }
    }
  };

  const respond = async (
    socket: Socket<undefined>,
    agent: Agent,
    request: AgentRequest
  ) => {
    try {
      const result = await answer(agent, request);
      enqueue(socket, agent, { id: request.id, ok: true, result });
    } catch (error) {
      enqueue(socket, agent, {
        error:
          error instanceof RequestError
            ? error.message
            : `internal error: ${String(error)}`,
        id: request.id,
        ok: false,
      });
    }
  };

  // ---- agent input ----

  const closeAgent = (
    socket: Socket<undefined>,
    agent: Agent,
    error: string
  ) => {
    enqueue(socket, agent, { error, id: null, ok: false });
    socket.end();
  };

  const onAgentLine = (
    socket: Socket<undefined>,
    agent: Agent,
    line: string
  ) => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      if (agent.authed) {
        enqueue(socket, agent, { error: "invalid JSON", id: null, ok: false });
      } else {
        closeAgent(socket, agent, "invalid JSON");
      }
      return;
    }
    if (!agent.authed) {
      if (!isAgentHello(message) || !tokensEqual(message.token, token)) {
        closeAgent(socket, agent, "unauthorized");
        return;
      }
      agent.authed = true;
      if (agent.helloTimer !== null) {
        clearTimeout(agent.helloTimer);
        agent.helloTimer = null;
      }
      agent.wantsCommits =
        message.stores === undefined || message.stores.length === 0
          ? null
          : globMatcher(message.stores);
      enqueue(socket, agent, {
        hello: bridgeHello,
        pages: [...pages.values()].map(pageInfo),
        protocol: agentProtocolVersion,
      });
      if (authedAgents() === 1) {
        syncWatching();
      }
      return;
    }
    if (!isAgentRequest(message)) {
      const id =
        typeof message === "object" &&
        message !== null &&
        "id" in message &&
        (typeof message.id === "number" || typeof message.id === "string")
          ? message.id
          : null;
      enqueue(socket, agent, {
        error: "not a request: expected { id, channel, payload }",
        id,
        ok: false,
      });
      return;
    }
    void respond(socket, agent, message);
  };

  await mkdir(stateDir, { mode: 0o700, recursive: true });
  await rm(socketPath, { force: true });

  const listener = Bun.listen<undefined>({
    socket: {
      close: (socket) => {
        const agent = agents.get(socket);
        agents.delete(socket);
        if (agent?.helloTimer !== null && agent?.helloTimer !== undefined) {
          clearTimeout(agent.helloTimer);
        }
        if (agent?.authed === true && authedAgents() === 0) {
          syncWatching();
        }
      },
      data: (socket, chunk) => {
        const agent = agents.get(socket);
        if (agent === undefined) {
          return;
        }
        const { lines, overflow } = agent.read(chunk);
        if (overflow) {
          closeAgent(socket, agent, `line longer than ${maxLineBytes} bytes`);
          return;
        }
        for (const line of lines) {
          onAgentLine(socket, agent, line);
        }
      },
      drain: (socket) => {
        const agent = agents.get(socket);
        if (agent !== undefined) {
          writeQueued(socket, agent);
        }
      },
      open: (socket) => {
        const agent: Agent = {
          authed: false,
          dropped: 0,
          helloTimer: null,
          queued: [],
          queuedBytes: 0,
          read: createLineReader(maxLineBytes),
          wantsCommits: null,
        };
        agent.helloTimer = setTimeout(
          () => closeAgent(socket, agent, "no hello"),
          helloTimeoutMs
        );
        agents.set(socket, agent);
      },
    },
    unix: socketPath,
  });
  await chmod(socketPath, 0o600);

  const server = Bun.serve<PageData>({
    fetch: (request, bunServer) => {
      const url = new URL(request.url);
      const origin = request.headers.get("origin");
      const originAllowed =
        origin === null ||
        isLocalOrigin(origin) ||
        options.allowOrigin?.(origin) === true;
      if (
        url.pathname !== "/page" ||
        !originAllowed ||
        !tokensEqual(url.searchParams.get("token") ?? "", token)
      ) {
        return new Response("forbidden", { status: 403 });
      }
      nextPage += 1;
      return bunServer.upgrade(request, {
        data: { id: `page-${nextPage}`, kind: "page" },
      })
        ? undefined
        : new Response("expected a WebSocket", { status: 426 });
    },
    hostname: "127.0.0.1",
    port: options.port ?? 0,
    websocket: {
      close: (ws) => {
        const page = pages.get(ws.data.id);
        if (page === undefined) {
          return;
        }
        pages.delete(page.id);
        for (const wake of page.snapshotWaiters) {
          wake();
        }
        broadcast({ event: "page-closed", page: page.id });
      },
      message: (ws, data) => {
        const page = pages.get(ws.data.id);
        if (page === undefined || typeof data !== "string") {
          return;
        }
        let message: unknown;
        try {
          message = JSON.parse(data);
        } catch {
          return;
        }
        if (isProcessMessage(message)) {
          onPageMessage(page, message);
        }
      },
      open: (ws) => {
        const page: Page = {
          hookMode: null,
          id: ws.data.id,
          label: ws.data.id,
          pending: new Map(),
          snapshot: null,
          snapshotWaiters: new Set(),
          ws,
        };
        pages.set(page.id, page);
        sendToPage(page, { type: "connect" });
        if (authedAgents() > 0) {
          sendToPage(page, { measuring: false, type: "watch", watching: true });
        }
        broadcast({ event: "page-opened", page: pageInfo(page) });
      },
    },
  });

  const discovery: Discovery = {
    label,
    pid: process.pid,
    socket: socketPath,
    token,
    url: `ws://127.0.0.1:${server.port}/page`,
    version: 1,
  };
  const discoveryPath = path.join(stateDir, discoveryFile);
  await writeFile(discoveryPath, `${JSON.stringify(discovery, null, 2)}\n`, {
    mode: 0o600,
  });

  return {
    ...discovery,
    discoveryPath,
    stop: async () => {
      await server.stop(true);
      listener.stop(true);
      await rm(socketPath, { force: true });
      await rm(discoveryPath, { force: true });
    },
  };
};

// The agent bridge: token auth on both sides, NDJSON framing, request routing to a page, and commit events.
import { afterEach, expect, test } from "bun:test";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { request } from "node:http";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import { connectAgent } from "@/bridge/agent-client";

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) {
    // In order: a page must go before the bridge it talks to.
    // oxlint-disable-next-line no-await-in-loop
    await cleanup();
  }
});

/** The file's permission bits, as octal text. */
const permissions = async (file: string) => {
  const { mode } = await stat(file);
  return mode.toString(8).slice(-3);
};

/** Polls `check` every 10ms, up to about two seconds. */
const waitFor = async (
  check: () => boolean | Promise<boolean>,
  tries = 200
): Promise<void> => {
  if (tries === 0 || (await check())) {
    return;
  }
  await Bun.sleep(10);
  await waitFor(check, tries - 1);
};

interface RunningBridge {
  readonly discoveryPath: string;
  readonly socket: string;
  readonly token: string;
  readonly url: string;
  /** SIGTERM, as a dev server shutting down sends. */
  readonly stop: () => Promise<void>;
}

// The bridge runs as the Vite plugin runs it: `cli.ts serve --json` in its own process. (The test runner's DOM
// shims replace globals like Response, which an in-process server would pick up.)
const bridge = async (
  extra: readonly string[] = []
): Promise<RunningBridge> => {
  const stateDir = await mkdtemp(path.join(tmpdir(), "dd-bridge-"));
  const child = Bun.spawn(
    [
      "bun",
      path.join(import.meta.dir, "cli.ts"),
      "serve",
      "--json",
      "--state-dir",
      stateDir,
      ...extra,
    ],
    { stderr: "inherit", stdout: "pipe" }
  );
  cleanups.push(() => rm(stateDir, { force: true, recursive: true }));
  const stop = async () => {
    child.kill("SIGTERM");
    await child.exited;
  };
  cleanups.push(stop);
  // The first stdout line is the endpoint.
  let text = "";
  for await (const chunk of child.stdout) {
    text += new TextDecoder().decode(chunk);
    if (text.includes("\n")) {
      break;
    }
  }
  if (!text.includes("\n")) {
    throw new Error("bridge exited before printing its endpoint");
  }
  return { ...JSON.parse(text.slice(0, text.indexOf("\n"))), stop };
};

/** A raw socket speaking NDJSON, for what the agent client would never send. */
const rawAgent = async (socketPath: string) => {
  const lines: unknown[] = [];
  let buffered = "";
  let closed = false;
  const socket = await Bun.connect({
    socket: {
      close: () => {
        closed = true;
      },
      data: (_socket, chunk) => {
        buffered += new TextDecoder().decode(chunk);
        const parts = buffered.split("\n");
        buffered = parts.pop() ?? "";
        lines.push(...parts.filter(Boolean).map((line) => JSON.parse(line)));
      },
    },
    unix: socketPath,
  });
  cleanups.push(() => {
    socket.end();
  });
  return {
    isClosed: () => closed,
    lines,
    send: (text: string) => socket.write(text),
  };
};

// Pages run as their own process, as in an app: the test runner's DOM shims cannot open real sockets anyway.
const connectPage = async (started: RunningBridge) => {
  const page = Bun.spawn(
    [
      "bun",
      path.join(import.meta.dir, "test-page.ts"),
      started.url,
      started.token,
    ],
    { stderr: "inherit", stdin: "pipe", stdout: "ignore" }
  );
  cleanups.push(() => {
    page.kill();
  });
  const agent = await connectAgent({ discovery: started });
  await waitFor(async () => {
    const pages = await agent.request("pages", {});
    return Array.isArray(pages) && pages.length > 0;
  });
  agent.close();
  return {
    set: (store: string, value: number) => {
      page.stdin.write(`set ${store} ${value}\n`);
      page.stdin.flush();
    },
  };
};

const statusOf = async (url: string, origin?: string) => {
  const outgoing = request(url.replace("ws:", "http:"), {
    headers: origin === undefined ? {} : { origin },
  });
  outgoing.end();
  const [response] = (await once(outgoing, "response")) as [IncomingMessage];
  response.resume();
  return response.statusCode;
};

test("the discovery file is private and names the socket, url and token", async () => {
  const started = await bridge();
  const discovery = JSON.parse(await readFile(started.discoveryPath, "utf-8"));
  expect(discovery).toMatchObject({
    socket: started.socket,
    token: started.token,
    url: started.url,
    version: 1,
  });
  expect(await permissions(started.discoveryPath)).toBe("600");
  expect(await permissions(started.socket)).toBe("600");
  expect(started.url).toStartWith("ws://127.0.0.1:");

  await started.stop();
  expect(await Bun.file(started.discoveryPath).exists()).toBe(false);
  expect(await Bun.file(started.socket).exists()).toBe(false);
});

test("an agent with a wrong token is refused and disconnected", async () => {
  const started = await bridge();
  await expect(
    connectAgent({ discovery: { socket: started.socket, token: "wrong" } })
  ).rejects.toThrow("unauthorized");

  const raw = await rawAgent(started.socket);
  raw.send(`${JSON.stringify({ channel: "pages", id: 1, payload: {} })}\n`);
  await waitFor(raw.isClosed);
  expect(raw.lines).toEqual([{ error: "unauthorized", id: null, ok: false }]);
  expect(raw.isClosed()).toBe(true);
});

test("a page with a wrong token or a foreign origin cannot connect", async () => {
  const started = await bridge();
  const url = new URL(started.url);
  url.searchParams.set("token", "wrong");
  expect(await statusOf(url.href)).toBe(403);
  url.searchParams.set("token", started.token);
  expect(await statusOf(url.href, "https://evil.example")).toBe(403);
  expect(await statusOf(url.href, "http://localhost:5173")).toBe(426);
});

test("framing: requests split across writes work, bad lines get errors, and an endless line closes", async () => {
  const started = await bridge(["--max-line-bytes", "4096"]);
  const raw = await rawAgent(started.socket);
  const hello = JSON.stringify({
    hello: "spice-devtools-agent",
    protocol: 2,
    token: started.token,
  });
  raw.send(`${hello.slice(0, 10)}`);
  raw.send(`${hello.slice(10)}\n{"id":1,"chan`);
  raw.send(`nel":"pages","payload":{}}\nnot json\n{"id":2,"channel":"nope"}\n`);
  await waitFor(() => raw.lines.length >= 4);
  expect(raw.lines).toEqual([
    { hello: "spice-devtools", pages: [], protocol: 2 },
    { error: "invalid JSON", id: null, ok: false },
    {
      error: "not a request: expected { id, channel, payload }",
      id: 2,
      ok: false,
    },
    { id: 1, ok: true, result: [] },
  ]);

  raw.send("x".repeat(4097));
  await waitFor(raw.isClosed);
  expect(raw.isClosed()).toBe(true);
});

test("requests reach the page: snapshot, stores by glob, read-store, and a missing store", async () => {
  const started = await bridge();
  await connectPage(started);
  const agent = await connectAgent({ discovery: started });
  cleanups.push(agent.close);

  const rows = await agent.request("stores", { glob: "ca*" });
  expect(rows).toMatchObject([{ family: "named", name: "cart", version: 0 }]);
  expect(await agent.request("read-store", { name: "cart" })).toEqual({
    name: "cart",
    stale: false,
    truncated: false,
    value: { items: [1, 2] },
    version: 0,
  });
  await expect(agent.request("read-store", { name: "gone" })).rejects.toThrow(
    'no store "gone"'
  );
  await expect(
    agent.request("read-store", { name: "cart", page: "x" })
  ).rejects.toThrow('no page "x"');
});

test("an agent hears commits of the stores its globs match, and nothing else", async () => {
  const started = await bridge();
  const page = await connectPage(started);
  const agent = await connectAgent({ discovery: started, stores: ["ca*"] });
  cleanups.push(agent.close);
  const events: unknown[] = [];
  agent.onEvent((event) => events.push(event));
  // A request round trip guarantees the page is watching before the writes.
  await agent.request("snapshot", {});

  page.set("count", 1);
  page.set("cart", 1);
  page.set("cart", 2);
  await waitFor(() => events.length > 0);
  expect(events).toEqual([
    {
      commits: [{ kind: "default", name: "cart", version: expect.any(Number) }],
      event: "store-commits",
      page: expect.stringMatching(/^page-\d+$/u),
    },
  ]);
});

import { afterEach, expect, expectTypeOf, test } from "bun:test";
import { EventEmitter } from "node:events";
import { MessageChannel as NodeChannel, Worker } from "node:worker_threads";

import { bridgeEdge } from "@usespice/rpc";

import { connectPort, createPortServer } from "@/port";
import type { EmitterPort, Port } from "@/port";
import { feed, serveFeed } from "@/testing/feed-edge";

const workers: Worker[] = [];
afterEach(async () => {
  await Promise.all(workers.splice(0).map((worker) => worker.terminate()));
});

test("a client in this thread calls a server in a worker thread, and hears its events in order", async () => {
  const worker = new Worker(new URL("testing/feed-worker.ts", import.meta.url));
  workers.push(worker);
  const client = bridgeEdge(feed, connectPort(worker));
  const seen: number[] = [];
  client.subscribe({ item: ({ n }) => seen.push(n) });
  expect(await client.ping()).toBe(1);
  expect(await client.burst({ count: 1000 })).toBe(1000);
  expect(seen).toEqual(Array.from({ length: 1000 }, (_, n) => n));
});

type ElectronStylePort = EventEmitter & EmitterPort & { peer?: EventEmitter };

const electronStylePort = (): ElectronStylePort => {
  // Electron's MessagePortMain is an EventEmitter, so this stand-in is one too.
  // oxlint-disable-next-line unicorn/prefer-event-target
  const port = new EventEmitter() as ElectronStylePort;
  Object.assign(port, {
    postMessage: (message: unknown) => {
      const copy = structuredClone(message);
      setTimeout(() => port.peer?.emit("message", { data: copy }), 0);
    },
  });
  return port;
};

/** Two Electron-style ports: listeners get `{ data }`, delivered on a later task. */
const emitterPair = () => {
  const a = electronStylePort();
  const b = electronStylePort();
  a.peer = b;
  b.peer = a;
  return { a, b };
};

test("emitter-style ports (Electron MessagePortMain, parentPort) work and are released on disconnect", async () => {
  const { a, b } = emitterPair();
  const server = createPortServer<"main">();
  serveFeed(server.transport);
  const disconnect = server.connect(b, "main");
  const client = bridgeEdge(feed, connectPort(a));
  expect(await client.ping()).toBe(1);
  disconnect();
  expect(b.listenerCount("message")).toBe(0);
});

test("real port types fit Port without casts", () => {
  const { port1 } = new MessageChannel();
  const ports: readonly Port[] = [port1, new NodeChannel().port1];
  expect(ports).toHaveLength(2);
  // Type-only: browser and Node workers are ports too.
  expectTypeOf<Worker>().toMatchTypeOf<Port>();
  expectTypeOf<globalThis.Worker>().toMatchTypeOf<Port>();
});

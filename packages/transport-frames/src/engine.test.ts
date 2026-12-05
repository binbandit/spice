// Client and server engines over an asynchronous, structured-cloning loopback.
import { expect, test } from "bun:test";

import {
  bridgeEdge,
  declareRpcEdge,
  eventChannel,
  methodChannel,
  rpcMethod,
  rpcString,
  rpcType,
  serveEdge,
} from "@usespice/rpc";

import { createFrameClient } from "@/client";
import { missDetail } from "@/frame";
import type { Batching } from "@/link";
import { createFrameServer } from "@/server";
import { drained, loopback } from "@/testing/loopback";

const feed = declareRpcEdge("feed", {
  events: rpcType<{ item: { readonly n: number } }>(),
  methods: {
    echo: rpcMethod<unknown>().args({ value: rpcString() }),
    snapshot: rpcMethod<number>().noArgs,
  },
});

const setup = (batching: Batching = "microtask") => {
  const wire = loopback();
  const server = createFrameServer<string>({ batching });
  server.connect(wire.b, "window-1");
  let served = 0;
  const edge = serveEdge(feed, {
    handlers: {
      echo: { run: ({ value }) => value, trust: "open" },
      snapshot: {
        // Like a watch: answers with a snapshot, then pushes once it has answered.
        run: () => {
          setTimeout(() => {
            edge.emit("item", { n: served + 1 });
          }, 0);
          served += 1;
          return served;
        },
        trust: "open",
      },
    },
    transport: server.transport,
    trust: { open: { kind: "open", why: "test" } },
  });
  const client = createFrameClient(wire.a, { batching });
  return { client, edge, notes: bridgeEdge(feed, client), server, wire };
};

test("a reply arrives before the pushes sent after it", async () => {
  const { notes } = setup();
  const seen: string[] = [];
  notes.subscribe({ item: ({ n }) => seen.push(`item ${n}`) });
  seen.push(`snapshot ${await notes.snapshot()}`);
  await notes.echo({ value: "barrier" });
  expect(seen).toEqual(["snapshot 1", "item 2"]);
});

test.each([
  ["microtask", 1],
  ["none", 10],
] as const)(
  "with %s batching, 10 calls in one task take %i message(s)",
  async (batching, messages) => {
    const { notes, wire } = setup(batching);
    const replies = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        notes.echo({ value: `v${index}` })
      )
    );
    expect(replies).toEqual(
      Array.from({ length: 10 }, (_, index) => `v${index}`)
    );
    expect(wire.sent.a).toBe(messages);
  }
);

test("events keep their order across batches", async () => {
  const { edge, notes } = setup();
  const seen: number[] = [];
  notes.subscribe({ item: ({ n }) => seen.push(n) });
  for (let n = 0; n < 500; n += 1) {
    edge.emit("item", { n });
    if (n % 97 === 0) {
      // Yields now and then, so the emits span several batches.
      // oxlint-disable-next-line no-await-in-loop
      await Promise.resolve();
    }
  }
  await notes.echo({ value: "barrier" });
  expect(seen).toEqual(Array.from({ length: 500 }, (_, n) => n));
});

test("a payload that cannot be cloned fails only its own call", async () => {
  const { client } = setup();
  const channel = methodChannel("feed", "echo");
  const results = await Promise.allSettled([
    client.invoke(channel, { value: "a" }),
    client.invoke(channel, { value: () => "functions do not clone" }),
    client.invoke(channel, { value: "c" }),
  ]);
  expect(results.map((result) => result.status)).toEqual([
    "fulfilled",
    "rejected",
    "fulfilled",
  ]);
  expect(results[0]).toEqual({
    status: "fulfilled",
    value: { ok: true, value: "a" },
  });
});

test("a reply that cannot be cloned still settles its call", async () => {
  const wire = loopback();
  const server = createFrameServer<null>();
  server.connect(wire.b, null);
  server.transport.handle("odd", () =>
    Promise.resolve({ ok: true, value: Symbol("no clone") })
  );
  const client = createFrameClient(wire.a);
  await expect(client.invoke("odd", null)).rejects.toThrow(
    "the reply could not be sent:"
  );
});

test("an unserved channel rejects with molten's miss text, and a throwing handler with its error", async () => {
  const { client, server } = setup();
  await expect(
    client.invoke(methodChannel("feed", "nope"), {})
  ).rejects.toThrow(missDetail(methodChannel("feed", "nope")));
  server.transport.handle("raw", () => Promise.reject(new Error("raw failed")));
  await expect(client.invoke("raw", null)).rejects.toThrow("Error: raw failed");
});

test("failPending and close reject waiting calls; close rejects later ones too", async () => {
  const wire = loopback();
  const client = createFrameClient(wire.a);
  const waiting = client.invoke("never", null);
  client.failPending("the worker restarted");
  await expect(waiting).rejects.toThrow("the worker restarted");
  const stuck = client.invoke("never", null);
  client.close("gone");
  await expect(stuck).rejects.toThrow("gone");
  await expect(client.invoke("never", null)).rejects.toThrow("gone");
});

// Regression (review phase 2, B2): a call whose caller was told it failed must not run on the server.
test.each(["close", "failPending"] as const)(
  "a call rejected by %s while its frame was queued is never sent",
  async (cancel) => {
    const wire = loopback();
    const server = createFrameServer<string>();
    let ran = 0;
    server.transport.handle(methodChannel("notes", "delete"), () => {
      ran += 1;
      return Promise.resolve({ ok: true, value: null });
    });
    server.connect(wire.b, "main");
    const client = createFrameClient(wire.a);
    const call = client.invoke(methodChannel("notes", "delete"), {});
    client[cancel]("window closing");
    await expect(call).rejects.toThrow("window closing");
    await drained();
    await drained();
    expect([ran, wire.sent.a]).toEqual([0, 0]);
  }
);

test("after failPending the client keeps working: new calls are sent and answered", async () => {
  const wire = loopback();
  const server = createFrameServer<string>();
  let ran = 0;
  server.transport.handle(methodChannel("notes", "delete"), () => {
    ran += 1;
    return Promise.resolve({ ok: true, value: null });
  });
  server.connect(wire.b, "main");
  const client = createFrameClient(wire.a);
  const dropped = client.invoke(methodChannel("notes", "delete"), {});
  client.failPending("the worker restarted");
  await expect(dropped).rejects.toThrow("the worker restarted");
  await expect(
    client.invoke(methodChannel("notes", "delete"), {})
  ).resolves.toEqual({
    ok: true,
    value: null,
  });
  expect(ran).toBe(1);
});

test("a throwing listener does not stop the others, and its error is reported", async () => {
  const { edge, notes } = setup();
  const seen: number[] = [];
  const reported: unknown[] = [];
  const { reportError } = globalThis;
  globalThis.reportError = (error) => reported.push(error);
  try {
    notes.subscribe({
      item: () => {
        throw new Error("listener broke");
      },
    });
    notes.subscribe({ item: ({ n }) => seen.push(n) });
    edge.emit("item", { n: 7 });
    edge.emit("item", { n: 8 });
    await notes.echo({ value: "barrier" });
  } finally {
    globalThis.reportError = reportError;
  }
  expect(seen).toEqual([7, 8]);
  expect(reported.map(String)).toEqual([
    "Error: listener broke",
    "Error: listener broke",
  ]);
});

test("a disconnected link no longer hears broadcasts", async () => {
  const wire = loopback();
  const server = createFrameServer<null>();
  const disconnect = server.connect(wire.b, null);
  disconnect();
  server.transport.broadcast(eventChannel("feed", "item"), { n: 1 });
  await Promise.resolve();
  expect(wire.sent.b).toBe(0);
});

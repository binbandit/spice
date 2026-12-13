import { expect, test } from "bun:test";

import { bridgeEdge, methodChannel, probeChannel } from "@usespice/rpc";

import { createFrameClient, createFrameServer, missDetail } from "@/index";
import { drained, loopback } from "@/testing/loopback";
import { notes, serveNotes } from "@/testing/notes-edge";
import type { NotesSender } from "@/testing/notes-edge";

test("two links and a probe share one edge installation and keep their senders", async () => {
  const load = Promise.withResolvers<void>();
  const misses: string[] = [];
  const server = createFrameServer<NotesSender>({
    missKey: (channel) => channel.split(":")[1] ?? channel,
    onMiss: async (channel) => {
      misses.push(channel);
      await load.promise;
      serveNotes(server.transport);
    },
  });
  const first = loopback();
  const second = loopback();
  server.connect(first.b, "trusted");
  server.connect(second.b, "untrusted");
  const a = createFrameClient(first.a, { batching: "none" });
  const b = createFrameClient(second.a, { batching: "none" });
  const client = bridgeEdge(notes, a);
  const found = client.find({ id: "a" });
  const denied = b.invoke(methodChannel("notes", "find"), { id: "b" });
  const probe = b.invoke(probeChannel("notes"), "count");
  await drained();
  expect(misses).toEqual([methodChannel("notes", "find")]);
  expect([first.sent.b, second.sent.b]).toEqual([0, 0]);
  load.resolve();
  await expect(found).resolves.toBe("note a");
  await expect(denied).resolves.toMatchObject({
    failure: { code: "edge/untrusted-sender" },
    ok: false,
  });
  await expect(probe).resolves.toEqual({ ok: true, value: true });
  await expect(client.count()).resolves.toBe(3);
  expect(misses).toHaveLength(1);
});

test("the default key shares failures per channel and a later miss can retry", async () => {
  const wire = loopback();
  const attempts: string[] = [];
  const server = createFrameServer<null>({
    onMiss: (channel) => {
      attempts.push(channel);
      if (attempts.length === 1) {
        return Promise.reject(new Error("load failed"));
      }
      server.transport.handle(channel, () =>
        Promise.resolve({ ok: true, value: channel })
      );
    },
  });
  server.connect(wire.b, null);
  const client = createFrameClient(wire.a);
  const results = await Promise.allSettled([
    client.invoke("one", null),
    client.invoke("one", null),
    client.invoke("two", null),
  ]);
  expect(results).toEqual([
    { reason: new Error("load failed"), status: "rejected" },
    { reason: new Error("load failed"), status: "rejected" },
    { status: "fulfilled", value: { ok: true, value: "two" } },
  ]);
  expect(attempts).toEqual(["one", "two"]);
  await expect(client.invoke("one", null)).resolves.toEqual({
    ok: true,
    value: "one",
  });
  expect(attempts).toEqual(["one", "two", "one"]);
});

test("a synchronous loader exception is reported and an uninstalled channel still misses", async () => {
  const wire = loopback();
  let attempts = 0;
  const server = createFrameServer<null>({
    onMiss: () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("unavailable");
      }
    },
  });
  server.connect(wire.b, null);
  const client = createFrameClient(wire.a);
  await expect(client.invoke("unknown", null)).rejects.toThrow("unavailable");
  await expect(client.invoke("unknown", null)).rejects.toThrow(
    missDetail("unknown")
  );
  await expect(client.invoke("unknown", null)).rejects.toThrow(
    missDetail("unknown")
  );
  expect(attempts).toBe(3);
});

test("a link disconnected while the installed handler runs gets no late reply", async () => {
  const wire = loopback();
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const server = createFrameServer<null>({
    onMiss: (channel) => {
      server.transport.handle(channel, async () => {
        started.resolve();
        await finish.promise;
        return { ok: true, value: null };
      });
    },
  });
  const disconnect = server.connect(wire.b, null);
  await wire.a.send({ ch: "lazy", id: 1, k: "call", p: null });
  await started.promise;
  disconnect();
  finish.resolve();
  await drained();
  expect(wire.sent.b).toBe(0);
});

test.each(["resolve", "reject"] as const)(
  "disconnect during installation drops the call and reply on %s",
  async (outcome) => {
    const wire = loopback();
    const load = Promise.withResolvers<void>();
    let runs = 0;
    const server = createFrameServer<null>({
      onMiss: async (channel) => {
        await load.promise;
        server.transport.handle(channel, () => {
          runs += 1;
          return Promise.resolve({ ok: true, value: null });
        });
      },
    });
    const disconnect = server.connect(wire.b, null);
    await wire.a.send({ ch: "lazy", id: 1, k: "call", p: null });
    await drained();
    disconnect();
    if (outcome === "resolve") {
      load.resolve();
    } else {
      load.reject(new Error("load failed"));
    }
    await drained();
    expect([runs, wire.sent.b]).toEqual([0, 0]);
  }
);

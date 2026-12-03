import { expect, test } from "bun:test";

import { createMemoryTransport } from "@/memory";

const ok = (value: unknown) => Promise.resolve({ ok: true as const, value });

test("payloads and replies are copies by default, so neither side can mutate the other's", async () => {
  const memory = createMemoryTransport<null>();
  const held: unknown[] = [];
  memory.server.handle("keep", (_sender, payload) => {
    held.push(payload);
    return ok(payload);
  });
  const sent = { list: [1] };
  const reply = await memory.connect(null).invoke("keep", sent);
  sent.list.push(2);
  expect(held).toEqual([{ list: [1] }]);
  expect(reply).toEqual({ ok: true, value: { list: [1] } });
  expect(reply).not.toBe(held[0]);
});

test("a value that could not cross a real transport fails here too", async () => {
  const memory = createMemoryTransport<null>();
  memory.server.handle("keep", (_sender, payload) => ok(payload));
  await expect(
    memory.connect(null).invoke("keep", { run: () => 1 })
  ).rejects.toThrow();
});

test("clone: false passes values through", async () => {
  const memory = createMemoryTransport<null>({ clone: false });
  const value = { n: 1 };
  memory.server.handle("same", (_sender, payload) => ok(payload));
  const reply = await memory.connect(null).invoke("same", value);
  expect(reply).toEqual({ ok: true, value });
  expect((reply as { value: unknown }).value).toBe(value);
});

test("each client calls as its own sender and every client hears broadcasts", async () => {
  const memory = createMemoryTransport<string>();
  memory.server.handle("who", (sender) => ok(sender));
  const main = memory.connect("main");
  const side = memory.connect("side");
  expect(await main.invoke("who", null)).toEqual({ ok: true, value: "main" });
  expect(await side.invoke("who", null)).toEqual({ ok: true, value: "side" });
  const heard: string[] = [];
  main.on("tick", () => heard.push("main"));
  side.on("tick", () => heard.push("side"));
  memory.server.broadcast("tick", 1);
  expect(heard).toEqual(["main", "side"]);
});

test("an unhandled channel rejects with the frame transports' miss text", async () => {
  await expect(
    createMemoryTransport<null>().connect(null).invoke("nope", null)
  ).rejects.toThrow("no handler for nope");
});

test("a throwing listener is reported and the others still run", () => {
  const memory = createMemoryTransport<null>();
  const client = memory.connect(null);
  const reported: unknown[] = [];
  const { reportError } = globalThis;
  globalThis.reportError = (error) => reported.push(error);
  const heard: number[] = [];
  try {
    client.on("tick", () => {
      throw new Error("bad listener");
    });
    client.on("tick", (n) => heard.push(n as number));
    memory.server.broadcast("tick", 5);
  } finally {
    globalThis.reportError = reportError;
  }
  expect(heard).toEqual([5]);
  expect(reported.map(String)).toEqual(["Error: bad listener"]);
});

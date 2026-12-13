import { expect, test } from "bun:test";

import { bridgeEdge } from "@usespice/rpc";

import { createFrameClient } from "@/index";
import type {
  EventFrame,
  FrameClientOptions,
  FrameLink,
  ReplyFrame,
} from "@/index";
import { notes } from "@/testing/notes-edge";

const event = (p: number): EventFrame => ({ ch: "item", k: "event", p });
const reply = (id: number, v: unknown): ReplyFrame => ({
  id,
  k: "reply",
  ok: true,
  v,
});

const setup = (options: FrameClientOptions = {}) => {
  let receive: ((message: unknown) => void) | undefined;
  const link: FrameLink = {
    listen: (listener) => {
      receive = listener;
      return () => {
        receive = undefined;
      };
    },
    send: () => {},
  };
  let time = 0;
  const tasks = new Set<() => void>();
  const client = createFrameClient(link, {
    batching: "none",
    holdIncoming: true,
    now: () => time,
    scheduleDrain: (run) => {
      tasks.add(run);
      return () => tasks.delete(run);
    },
    ...options,
  });
  const seen: unknown[] = [];
  client.on("item", (item) => {
    seen.push(item);
    time += 3;
  });
  return {
    client,
    deliver: (message: unknown) => receive?.(message),
    next: () => {
      const [run] = tasks;
      if (run === undefined) {
        throw new Error("no scheduled drain");
      }
      tasks.delete(run);
      run();
    },
    seen,
    tasks,
  };
};

test("without a hold, events dispatch synchronously without reading the clock or scheduling", () => {
  const { client, deliver, seen, tasks } = setup({
    holdIncoming: false,
    now: () => {
      throw new Error("unexpected timing");
    },
  });
  deliver([event(1), event(2), event(3)]);
  expect(seen).toEqual([1, 2, 3]);
  client.release();
  expect(tasks.size).toBe(0);
});

test("release preserves FIFO across messages, lets RPC replies settle before pushes and returns to synchronous delivery", async () => {
  const { client, deliver, next, seen, tasks } = setup();
  const rpc = bridgeEdge(notes, client);
  const snapshot = rpc.count().then((value) => seen.push(`count ${value}`));
  deliver([event(1), reply(1, { ok: true, value: 2 })]);
  deliver(event(3));
  expect(seen).toEqual([]);
  expect(tasks.size).toBe(0);
  client.release();
  expect(seen).toEqual([1]);
  expect(tasks.size).toBe(1);
  deliver(event(4));
  client.release();
  await snapshot;
  expect(seen).toEqual([1, "count 2"]);
  next();
  expect(seen).toEqual([1, "count 2", 3, 4]);
  expect(tasks.size).toBe(0);
  deliver([event(5), event(6), event(7)]);
  expect(seen).toEqual([1, "count 2", 3, 4, 5, 6, 7]);
});

test("each visible slice uses a fresh 6 ms budget and reentrant arrivals join the tail", () => {
  const { client, deliver, next, seen, tasks } = setup();
  client.on("item", (n) => {
    if (n === 1) {
      deliver(event(5));
    }
  });
  deliver([event(1), event(2), event(3), event(4)]);
  client.release();
  expect(seen).toEqual([1, 2]);
  next();
  expect(seen).toEqual([1, 2, 3, 4]);
  next();
  expect(seen).toEqual([1, 2, 3, 4, 5]);
  expect(tasks.size).toBe(0);
});

test("even a zero budget makes progress and a hidden slice skips the time limit", () => {
  let hidden = false;
  const { client, deliver, next, seen, tasks } = setup({
    drainBudgetMs: 0,
    isHidden: () => hidden,
  });
  deliver([event(1), event(2), event(3), event(4)]);
  client.release();
  expect(seen).toEqual([1]);
  hidden = true;
  next();
  expect(seen).toEqual([1, 2, 3, 4]);
  expect(tasks.size).toBe(0);
});

test("while hidden consecutive replies share a slice and a rejected reply still yields before an event", async () => {
  const { client, deliver, next, seen, tasks } = setup({
    drainBudgetMs: 0,
    isHidden: () => true,
  });
  const first = client.invoke("first", null);
  const second = client.invoke("second", null);
  deliver([reply(1, "ok"), { ...reply(2, "failed"), ok: false }, event(1)]);
  client.release();
  await expect(first).resolves.toBe("ok");
  await expect(second).rejects.toThrow("failed");
  expect(seen).toEqual([]);
  expect(tasks.size).toBe(1);
  next();
  expect(seen).toEqual([1]);
});

test.each(["close", "failPending"] as const)(
  "%s cancels a continuation, drops stale frames and rejects queued replies",
  async (cancel) => {
    const { client, deliver, seen, tasks } = setup({ drainBudgetMs: 1 });
    const call = client.invoke("old", null);
    deliver([event(1), reply(1, "old"), event(2)]);
    client.release();
    const [stale] = tasks;
    expect(stale).toBeDefined();
    client[cancel]("restart");
    expect(tasks.size).toBe(0);
    stale?.();
    client.release();
    await expect(call).rejects.toThrow("restart");
    expect(seen).toEqual([1]);
    deliver(event(3));
    expect(seen).toEqual(cancel === "close" ? [1] : [1, 3]);
  }
);

test("failPending before release clears old frames and keeps the startup hold", () => {
  const { client, deliver, seen } = setup();
  deliver(event(1));
  client.failPending("restart");
  deliver(event(2));
  expect(seen).toEqual([]);
  client.release();
  expect(seen).toEqual([2]);
});

test("release with no queued frames switches to immediate delivery without starting a slice", () => {
  const { client, deliver, seen, tasks } = setup({
    now: () => {
      throw new Error("unexpected timing");
    },
  });
  client.release();
  deliver(event(1));
  expect(seen).toEqual([1]);
  expect(tasks.size).toBe(0);
});

test("closing inside a listener stops the current slice", () => {
  const { client, deliver, seen, tasks } = setup();
  client.on("item", () => client.close());
  deliver([event(1), event(2), event(3)]);
  client.release();
  expect(seen).toEqual([1]);
  expect(tasks.size).toBe(0);
});

import { expect, test } from "bun:test";

import { SerialQueues } from "@/runtime/serial-queues";

test("work on one key runs in order, and a failure does not stop the queue", async () => {
  const queues = new SerialQueues();
  const ran: string[] = [];
  const gate = Promise.withResolvers<undefined>();
  queues.enqueue("panel", async () => {
    await gate.promise;
    ran.push("first");
  });
  queues.enqueue("panel", () => Promise.reject(new Error("second failed")));
  const done = Promise.withResolvers<undefined>();
  queues.enqueue("panel", () => {
    ran.push("third");
    done.resolve(undefined);
    return Promise.resolve();
  });
  expect(ran).toEqual([]);
  gate.resolve(undefined);
  await done.promise;
  expect(ran).toEqual(["first", "third"]);
});

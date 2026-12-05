import { Worker } from "node:worker_threads";

// Does per-microtask batching pay off over a MessagePort? Client here, server in a worker thread.
// Run: bun run bench (from this package). Prints one JSON line per mode.
/* oxlint-disable no-await-in-loop, no-console */
import { bridgeEdge } from "@usespice/rpc";
import type { Batching } from "@usespice/transport-frames";
import { connectPort } from "@usespice/transport-message-port";

import { feed } from "../src/testing/feed-edge";

const SEQUENTIAL = 5000;
const CONCURRENT = 20_000;
const EVENTS = 200_000;

const measure = async (batching: Batching) => {
  const worker = new Worker(
    new URL("../src/testing/feed-worker.ts", import.meta.url),
    { workerData: { batching } }
  );
  const client = bridgeEdge(feed, connectPort(worker, { batching }));
  let received = 0;
  client.subscribe({
    item: () => {
      received += 1;
    },
  });
  for (let index = 0; index < 500; index += 1) {
    await client.ping();
  }

  let start = performance.now();
  for (let index = 0; index < SEQUENTIAL; index += 1) {
    await client.ping();
  }
  const roundTripUs = ((performance.now() - start) / SEQUENTIAL) * 1000;

  start = performance.now();
  await Promise.all(Array.from({ length: CONCURRENT }, () => client.ping()));
  const callsPerSecond = CONCURRENT / ((performance.now() - start) / 1000);

  start = performance.now();
  await client.burst({ count: EVENTS });
  const eventsPerSecond = EVENTS / ((performance.now() - start) / 1000);

  await worker.terminate();
  return {
    batching,
    callsPerSecond: Math.round(callsPerSecond),
    eventsPerSecond: Math.round(eventsPerSecond),
    received,
    roundTripUs: Math.round(roundTripUs * 10) / 10,
  };
};

for (const batching of ["none", "microtask", "none", "microtask"] as const) {
  console.log(JSON.stringify(await measure(batching)));
}

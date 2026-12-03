import { parentPort, workerData } from "node:worker_threads";

// A worker thread serving `feed` on its parent port; `workerData.batching` picks the server's batching.
import type { Batching } from "@usespice/transport-frames";

import { createPortServer } from "@/port";
import { serveFeed } from "@/testing/feed-edge";

if (parentPort === null) {
  throw new Error("feed-worker must run as a worker thread");
}
const batching: Batching =
  workerData?.batching === "none" ? "none" : "microtask";
const server = createPortServer<"parent">({ batching });
serveFeed(server.transport);
server.connect(parentPort, "parent");

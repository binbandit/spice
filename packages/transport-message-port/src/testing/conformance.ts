import { MessageChannel } from "node:worker_threads";

// Preload for `bun run test:conformance`: the rpc suite over a real MessageChannel.
import { missDetail } from "@usespice/transport-frames";
import {
  conformanceWire,
  runConformanceOver,
} from "@usespice/transport-frames/testing";

import { connectPort, createPortServer } from "@/port";

runConformanceOver((sender) => {
  const { port1, port2 } = new MessageChannel();
  const server = createPortServer<typeof sender>();
  server.connect(port2, sender);
  return conformanceWire({
    client: connectPort(port1),
    missDetail,
    server: server.transport,
  });
});

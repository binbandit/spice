// Preload for `bun run test:conformance`: the rpc suite over a memory transport with cloning on.
import {
  conformanceWire,
  runConformanceOver,
} from "@usespice/transport-frames/testing";

import { createMemoryTransport } from "@/memory";

runConformanceOver((sender) => {
  const memory = createMemoryTransport<typeof sender>();
  return conformanceWire({
    client: memory.connect(sender),
    missDetail: (channel) => `no handler for ${channel}`,
    server: memory.server,
    // Delivery is synchronous: everything sent has already arrived.
    settle: () => Promise.resolve(),
  });
});

// Preload for `bun run test:conformance`: the rpc suite over the Tauri transport and a fake core.
import { missDetail } from "@usespice/transport-frames";
import {
  conformanceWire,
  runConformanceOver,
} from "@usespice/transport-frames/testing";

import { connectTauri } from "@/tauri";
import { fakeCore } from "@/testing/fake-core";

runConformanceOver((sender) => {
  const core = fakeCore(sender);
  // The suite wants the wire synchronously; calls made before the connect settles wait for it.
  const connected = connectTauri({ ipc: core.ipc });
  return conformanceWire({
    client: {
      invoke: async (channel, payload) => {
        const client = await connected;
        return client.invoke(channel, payload);
      },
      on: (channel, listener) => {
        let stop: (() => void) | null = null;
        let stopped = false;
        const attach = async () => {
          const client = await connected;
          if (!stopped) {
            stop = client.on(channel, listener);
          }
        };
        void attach();
        return () => {
          stopped = true;
          stop?.();
        };
      },
    },
    missDetail,
    server: core.server.transport,
  });
});

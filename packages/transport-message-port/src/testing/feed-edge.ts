import {
  declareRpcEdge,
  rpcMethod,
  rpcNumber,
  rpcType,
  serveEdge,
} from "@usespice/rpc";
import type { ServerTransport } from "@usespice/rpc";

/** A small edge for worker tests and the batching benchmark. */
export const feed = declareRpcEdge("feed", {
  events: rpcType<{ item: { readonly n: number } }>(),
  methods: {
    burst: rpcMethod<number>().args({ count: rpcNumber() }),
    ping: rpcMethod<number>().noArgs,
  },
});

export const serveFeed = <Sender>(transport: ServerTransport<Sender>) => {
  const edge = serveEdge(feed, {
    handlers: {
      // Emits inside the handler, so on the ordered link the reply lands after the last item.
      burst: {
        run: ({ count }) => {
          for (let n = 0; n < count; n += 1) {
            edge.emit("item", { n });
          }
          return count;
        },
        trust: "open",
      },
      ping: { run: () => 1, trust: "open" },
    },
    transport,
    trust: { open: { kind: "open", why: "tests and benchmarks" } },
  });
  return edge;
};

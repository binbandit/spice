// Type flow from one edge declaration to both sides: client method signatures, event handlers and handler args.
import { expect, expectTypeOf, test } from "bun:test";

import { bridgeEdge } from "@/client";
import {
  declareRpcEdge,
  rpcMethod,
  rpcNullableMethod,
  rpcType,
} from "@/declaration";
import type { Envelope } from "@/envelope";
import {
  rpcLiteral,
  rpcNumber,
  rpcOptional,
  rpcString,
  rpcUnion,
} from "@/schema";
import { serveEdge } from "@/server";
import type { ClientTransport, ServerTransport } from "@/transport";

const notes = declareRpcEdge("notes", {
  events: rpcType<{ page: { readonly sessionId: string } }>(),
  methods: {
    count: rpcMethod<number>().noArgs,
    find: rpcNullableMethod<string>().args({ id: rpcString() }),
    rows: rpcMethod<readonly string[]>().args({
      limit: rpcOptional(rpcNumber()),
      view: rpcUnion(rpcLiteral("list"), rpcLiteral("board")),
    }),
  },
});

const loopback = () => {
  const handlers = new Map<
    string,
    (sender: null, payload: unknown) => Promise<Envelope<unknown>>
  >();
  const server: ServerTransport<null> = {
    broadcast: () => {},
    handle: (channel, run) => handlers.set(channel, run),
    removeHandler: (channel) => handlers.delete(channel),
  };
  const client: ClientTransport = {
    invoke: (channel, payload) =>
      handlers.get(channel)?.(null, payload) ??
      Promise.reject(new Error(channel)),
    on: () => () => {},
  };
  return { client, server };
};

test("one declaration types the client methods, the events and the handlers", async () => {
  const wire = loopback();
  serveEdge(notes, {
    handlers: {
      count: { run: () => 2, trust: "open" },
      find: {
        run: ({ id }) => {
          expectTypeOf(id).toEqualTypeOf<string>();
          return id === "" ? null : id;
        },
        trust: "open",
      },
      rows: {
        run: (args) => {
          expectTypeOf(args).toEqualTypeOf<{
            readonly limit?: number;
            readonly view: "list" | "board";
          }>();
          return [args.view];
        },
        trust: "open",
      },
    },
    transport: wire.server,
    trust: { open: { kind: "open", why: "a loopback test" } },
  });
  const client = bridgeEdge(notes, wire.client);
  expectTypeOf(client.count).toEqualTypeOf<() => Promise<number>>();
  expectTypeOf(client.find).toEqualTypeOf<
    (args: { readonly id: string }) => Promise<string | null>
  >();
  expectTypeOf<Parameters<typeof client.subscribe>[0]>().toEqualTypeOf<{
    readonly page?: (payload: { readonly sessionId: string }) => void;
  }>();
  expect(await client.rows({ view: "board" })).toEqual(["board"]);
  // @ts-expect-error a no-args method takes nothing
  expect(await client.count("extra")).toBe(2);
});

test("an edge without events has no subscribe in its client type", () => {
  const quiet = declareRpcEdge("quiet", {
    methods: { ping: rpcMethod<"pong">().noArgs },
  });
  const client = bridgeEdge(quiet, loopback().client);
  expectTypeOf(client).not.toHaveProperty("subscribe");
  expect("subscribe" in client).toBe(false);
});

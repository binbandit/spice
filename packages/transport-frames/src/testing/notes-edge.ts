import {
  declareRpcEdge,
  rpcArray,
  rpcMethod,
  rpcNullableMethod,
  rpcNumber,
  rpcOptional,
  rpcString,
  serveEdge,
} from "@usespice/rpc";
import type { ServerTransport } from "@usespice/rpc";

/** The `notes` edge the golden exchanges are written against (see `fixtures/exchanges.json`). */
export const notes = declareRpcEdge("notes", {
  methods: {
    count: rpcMethod<number>().noArgs,
    find: rpcNullableMethod<string>().args({ id: rpcString() }),
    rows: rpcMethod<string[]>().args({
      held: rpcOptional(rpcArray(rpcString())),
      sessionId: rpcString(),
      start: rpcNumber(),
    }),
  },
});

export type NotesSender = "trusted" | "untrusted";

export const serveNotes = (transport: ServerTransport<NotesSender>) =>
  serveEdge(notes, {
    handlers: {
      count: { run: () => 3, trust: "open" },
      find: {
        run: ({ id }) => (id === "missing" ? null : `note ${id}`),
        trust: "trusted",
      },
      rows: {
        run: ({ sessionId, start }, _sender, context) => {
          if (sessionId === "boom") {
            throw new Error("rows exploded");
          }
          if (sessionId === "typed") {
            throw context.fail("notes/locked", "the session is locked");
          }
          return [`${sessionId}@${start}`];
        },
        trust: "open",
      },
    },
    transport,
    trust: {
      open: { kind: "open", why: "fixture" },
      trusted: {
        denial: "only trusted windows may read notes",
        kind: "require",
        test: (sender) => sender === "trusted",
      },
    },
  });

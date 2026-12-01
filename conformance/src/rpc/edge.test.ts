// RPC edge contract: channel grammar, envelopes, argument validation, failures, trust, probe, events
// (spec 2.9, 3.6, 4.5 tests 35-36).
import { describe, expect, test } from "bun:test";

import type { StandardSchemaV1 } from "@standard-schema/spec";

import type { MeasureDetail, Measures } from "@/impl/types";
import { impl } from "@/support/harness";
import { memoryTransport } from "@/support/transport";

const {
  EdgeCallFailure,
  bridgeEdge,
  declareRpcEdge,
  eventChannel,
  methodChannel,
  probeChannel,
  rpcArray,
  rpcMethod,
  rpcNullableMethod,
  rpcNumber,
  rpcObject,
  rpcOptional,
  rpcString,
  rpcType,
  serveEdge,
} = impl.rpc;

const notes = declareRpcEdge("notes", {
  events: rpcType<{ page: { sessionId: string; count: number } }>(),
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

interface Sender {
  readonly trusted: boolean;
}

const caught = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(EdgeCallFailure);
    return error as InstanceType<typeof EdgeCallFailure>;
  }
  throw new Error("expected the call to fail");
};

/** Serves `notes` with handlers that echo their input; every method is open unless a test overrides trust. */
const trustedSender: Sender = { trusted: true };

const servedNotes = (sender: Sender = trustedSender) => {
  const wire = memoryTransport(sender);
  const ran: string[] = [];
  const server = serveEdge(notes, {
    handlers: {
      count: { run: () => 3, trust: "open" },
      find: {
        run: ({ id }) => {
          ran.push(`find:${id}`);
          return id === "missing" ? null : `note ${id}`;
        },
        trust: "trusted",
      },
      rows: {
        run: (args, _sender, context) => {
          ran.push(`rows:${JSON.stringify(args)}`);
          if (args.sessionId === "boom") {
            throw new Error("rows exploded");
          }
          if (args.sessionId === "typed") {
            throw context.fail("notes/locked", "the session is locked");
          }
          return [`${args.sessionId}@${args.start}`];
        },
        trust: "open",
      },
    },
    transport: wire.server,
    trust: {
      open: { kind: "open", why: "tests" },
      trusted: {
        denial: "only trusted windows may read notes",
        kind: "require",
        test: (from) => from.trusted,
      },
    },
  });
  const client = bridgeEdge(notes, wire.client);
  return { client, ran, server, wire };
};

describe("channel grammar", () => {
  test("method, event and probe channels are named dune-rpc:<edge>:m|e:<name> and dune-rpc:<edge>:probe", () => {
    expect(methodChannel("project", "watch")).toBe("dune-rpc:project:m:watch");
    expect(eventChannel("project", "page")).toBe("dune-rpc:project:e:page");
    expect(probeChannel("project")).toBe("dune-rpc:project:probe");
  });

  test("serveEdge handles one channel per method plus the probe channel", () => {
    const { wire } = servedNotes();
    expect([...wire.handlers.keys()].toSorted()).toEqual([
      "dune-rpc:notes:m:count",
      "dune-rpc:notes:m:find",
      "dune-rpc:notes:m:rows",
      "dune-rpc:notes:probe",
    ]);
  });

  test("declareRpcEdge returns a frozen declaration", () => {
    expect(notes.kind).toBe("rpc-edge");
    expect(notes.edge).toBe("notes");
    expect(notes.hasEvents).toBe(true);
    expect(Object.keys(notes.methods)).toEqual(["count", "find", "rows"]);
    expect(Object.isFrozen(notes)).toBe(true);
    expect(declareRpcEdge("quiet", { methods: {} }).hasEvents).toBe(false);
  });
});

describe("envelopes", () => {
  test("35. a call round-trips through the method channel and an ok envelope", async () => {
    const { client, wire } = servedNotes();
    await expect(client.rows({ sessionId: "s1", start: 0 })).resolves.toEqual([
      "s1@0",
    ]);
    expect(wire.calls).toEqual([
      {
        channel: "dune-rpc:notes:m:rows",
        payload: { sessionId: "s1", start: 0 },
      },
    ]);
    await expect(
      wire.client.invoke("dune-rpc:notes:m:find", { id: "a" })
    ).resolves.toEqual({
      ok: true,
      value: "note a",
    });
  });

  test("a no-args method sends an empty object", async () => {
    const { client, wire } = servedNotes();
    await expect(client.count()).resolves.toBe(3);
    expect(wire.calls).toEqual([
      { channel: "dune-rpc:notes:m:count", payload: {} },
    ]);
  });

  test("a nullable method may reply null", async () => {
    const { client } = servedNotes();
    await expect(client.find({ id: "missing" })).resolves.toBeNull();
  });

  test("the handler receives the validated args: undeclared fields are dropped", async () => {
    const { client, ran } = servedNotes();
    await client.rows({ extra: true, sessionId: "s1", start: 1 } as never);
    expect(ran).toEqual(['rows:{"sessionId":"s1","start":1}']);
  });

  test("a reply outside the envelope fails as edge/handler-failed", async () => {
    const client = bridgeEdge(notes, {
      invoke: () => Promise.resolve("not an envelope"),
      on: () => () => {},
    });
    const failure = await caught(client.count());
    expect([failure.code, failure.detail]).toEqual([
      "edge/handler-failed",
      "The edge replied outside its envelope.",
    ]);
  });

  test("EdgeCallFailure carries code and detail", async () => {
    const { client } = servedNotes();
    const failure = await caught(client.rows({ sessionId: "typed", start: 0 }));
    expect(failure.name).toBe("EdgeCallFailure");
    expect(failure.message).toBe("notes/locked: the session is locked");
  });
});

describe("validation failures", () => {
  test("35. invalid args fail as edge/invalid-args with the method, the path and the reason", async () => {
    const { client, ran } = servedNotes();
    const failure = await caught(
      client.rows({ sessionId: "s1", start: "zero" } as never)
    );
    expect(failure.code).toBe("edge/invalid-args");
    expect(failure.detail).toBe("rows: args.start: must be number, got string");
    const nested = await caught(
      client.rows({ held: ["a", 2], sessionId: "s1", start: 0 } as never)
    );
    expect(nested.detail).toBe(
      "rows: args.held[1]: must be string, got number"
    );
    const missing = await caught(client.rows({ start: 0 } as never));
    expect(missing.detail).toBe(
      "rows: args.sessionId: must be string, got undefined"
    );
    expect(ran).toEqual([]);
  });

  test("non-finite numbers are rejected", async () => {
    const { client } = servedNotes();
    const failure = await caught(
      client.rows({ sessionId: "s1", start: Number.NaN })
    );
    expect(failure.detail).toBe(
      "rows: args.start: must be number, got non-finite number"
    );
  });

  test("a no-args method still requires an object payload", async () => {
    const { wire } = servedNotes();
    await expect(
      wire.client.invoke("dune-rpc:notes:m:count", "x")
    ).resolves.toEqual({
      failure: {
        code: "edge/invalid-args",
        detail: "count: args: must be object, got string",
      },
      ok: false,
    });
  });

  test("any Standard Schema can validate args; several issues are counted in the detail", async () => {
    const twoIssues = {
      "~standard": {
        validate: () => ({
          issues: [
            { message: "bad a", path: ["a"] },
            { message: "bad b", path: ["b"] },
          ],
        }),
        vendor: "test",
        version: 1 as const,
      },
    };
    const edge = declareRpcEdge("std", {
      methods: { go: rpcMethod().args(twoIssues) },
    });
    const wire = memoryTransport(null);
    serveEdge(edge, {
      handlers: { go: { run: () => null, trust: "open" } },
      transport: wire.server,
      trust: { open: { kind: "open", why: "" } },
    });
    const failure = await caught(bridgeEdge(edge, wire.client).go({}));
    expect([failure.code, failure.detail]).toEqual([
      "edge/invalid-args",
      "go: args.a: bad a (+1 more)",
    ]);
  });

  test("a validator that throws or returns a malformed result fails as edge/validator-failed", async () => {
    const throwing = {
      "~standard": {
        validate: () => {
          throw new Error("validator bug");
        },
        vendor: "test",
        version: 1 as const,
      },
    };
    const malformed: StandardSchemaV1 = {
      "~standard": {
        validate: () =>
          ({ nothing: true }) as unknown as StandardSchemaV1.Result<unknown>,
        vendor: "test",
        version: 1,
      },
    };
    const edge = declareRpcEdge("broken", {
      methods: {
        bad: rpcMethod().args(malformed),
        boom: rpcMethod().args(throwing),
      },
    });
    const wire = memoryTransport(null);
    serveEdge(edge, {
      handlers: {
        bad: { run: () => null, trust: "open" },
        boom: { run: () => null, trust: "open" },
      },
      transport: wire.server,
      trust: { open: { kind: "open", why: "" } },
    });
    const client = bridgeEdge(edge, wire.client);
    const threw = await caught(client.boom({}));
    expect([threw.code, threw.detail]).toEqual([
      "edge/validator-failed",
      "boom: the args validator threw",
    ]);
    const bad = await caught(client.bad({}));
    expect([bad.code, bad.detail]).toEqual([
      "edge/validator-failed",
      "bad: the args validator returned a malformed result",
    ]);
  });

  test("rpcMethod().args rejects a field that is not a validator", () => {
    expect(() => rpcMethod().args({ id: "string" } as never)).toThrow(
      'rpcMethod().args: field "id" is not an rpc field validator'
    );
  });
});

describe("handler failures", () => {
  test("35. a handler that throws fails as edge/handler-failed with its message", async () => {
    const { client } = servedNotes();
    const failure = await caught(client.rows({ sessionId: "boom", start: 0 }));
    expect([failure.code, failure.detail]).toEqual([
      "edge/handler-failed",
      "rows exploded",
    ]);
  });

  test("a handler that throws context.fail(code, detail) fails with that code", async () => {
    const { client } = servedNotes();
    const failure = await caught(client.rows({ sessionId: "typed", start: 0 }));
    expect([failure.code, failure.detail]).toEqual([
      "notes/locked",
      "the session is locked",
    ]);
  });
});

describe("probe", () => {
  test("35. when the transport fails and the probe says the method is unknown, the call fails as edge/unknown-method", async () => {
    const wire = memoryTransport(null);
    serveEdge(
      declareRpcEdge("notes", { methods: { count: rpcMethod().noArgs } }),
      {
        handlers: { count: { run: () => 1, trust: "open" } },
        transport: wire.server,
        trust: { open: { kind: "open", why: "" } },
      }
    );
    const newer = bridgeEdge(notes, wire.client);
    const failure = await caught(newer.find({ id: "a" }));
    expect([failure.code, failure.detail]).toEqual([
      "edge/unknown-method",
      "find: the notes edge does not serve this method.",
    ]);
    expect(wire.calls.map((call) => [call.channel, call.payload])).toEqual([
      ["dune-rpc:notes:m:find", { id: "a" }],
      ["dune-rpc:notes:probe", "find"],
    ]);
  });

  test("when the transport fails for a served method, the call fails as edge/transport-failed with the transport error", async () => {
    const { wire } = servedNotes();
    const flaky = bridgeEdge(notes, {
      invoke: (channel, payload) =>
        channel.includes(":m:")
          ? Promise.reject(new Error("port closed"))
          : wire.client.invoke(channel, payload),
      on: wire.client.on,
    });
    const failure = await caught(flaky.count());
    expect([failure.code, failure.detail]).toEqual([
      "edge/transport-failed",
      "port closed",
    ]);
    expect(failure.stack).toContain("dune-edge:notes.count:1:1");
  });

  test("when the probe fails too, the call fails as edge/transport-failed", async () => {
    const wire = memoryTransport(null);
    const failure = await caught(bridgeEdge(notes, wire.client).count());
    expect([failure.code, failure.detail]).toEqual([
      "edge/transport-failed",
      "No handler registered for 'dune-rpc:notes:m:count'",
    ]);
    expect(wire.calls.map((call) => [call.channel, call.payload])).toEqual([
      ["dune-rpc:notes:m:count", {}],
      ["dune-rpc:notes:probe", "count"],
    ]);
  });

  test("the probe channel answers true for a served method and rejects a non-string payload", async () => {
    const { wire } = servedNotes();
    await expect(
      wire.client.invoke("dune-rpc:notes:probe", "rows")
    ).resolves.toEqual({ ok: true, value: true });
    await expect(
      wire.client.invoke("dune-rpc:notes:probe", 1)
    ).resolves.toEqual({
      failure: {
        code: "edge/invalid-args",
        detail: "probe: the payload must be a method name.",
      },
      ok: false,
    });
  });
});

describe("trust", () => {
  test("36. a failing require policy replies edge/untrusted-sender with the denial and never runs the handler", async () => {
    const reported: unknown[] = [];
    const wire = memoryTransport<Sender>({ trusted: false });
    let ran = 0;
    serveEdge(notes, {
      handlers: {
        count: { run: () => 0, trust: "open" },
        find: {
          run: () => {
            ran += 1;
            return null;
          },
          trust: "trusted",
        },
        rows: { run: () => [], trust: "open" },
      },
      report: (denied) => reported.push(denied),
      transport: wire.server,
      trust: {
        open: { kind: "open", why: "tests" },
        trusted: {
          denial: "only trusted windows may read notes",
          kind: "require",
          test: (from) => from.trusted,
        },
      },
    });
    const failure = await caught(
      bridgeEdge(notes, wire.client).find({ id: "a" })
    );
    expect([failure.code, failure.detail]).toEqual([
      "edge/untrusted-sender",
      "only trusted windows may read notes",
    ]);
    expect(ran).toBe(0);
    expect(reported).toEqual([{ method: "find", trust: "trusted" }]);
  });

  test("trust is checked before argument validation", async () => {
    const { client } = servedNotes({ trusted: false });
    const failure = await caught(client.find({ id: 1 } as never));
    expect(failure.code).toBe("edge/untrusted-sender");
  });

  test("a handler naming an undeclared trust policy, or a missing handler, throws when serving", () => {
    const wire = memoryTransport(null);
    const edge = declareRpcEdge("t", { methods: { a: rpcMethod().noArgs } });
    expect(() =>
      serveEdge(edge, {
        handlers: { a: { run: () => null, trust: "nope" } },
        transport: wire.server,
        trust: {},
      })
    ).toThrow('serveEdge(t): "a" names undeclared trust policy "nope".');
    expect(() =>
      serveEdge(edge, {
        handlers: {} as never,
        transport: wire.server,
        trust: {},
      })
    ).toThrow(
      'serveEdge(t): "a" names undeclared trust policy "<missing handler>".'
    );
  });
});

describe("events and lifecycle", () => {
  test("emit reaches subscribed handlers until they unsubscribe", () => {
    const { client, server } = servedNotes();
    const pages: unknown[] = [];
    const stop = client.subscribe({ page: (page) => pages.push(page) });
    server.emit("page", { count: 1, sessionId: "s1" });
    stop();
    server.emit("page", { count: 2, sessionId: "s1" });
    expect(pages).toEqual([{ count: 1, sessionId: "s1" }]);
  });

  test("an edge declared without events has no subscribe on its client", () => {
    const quiet = declareRpcEdge("quiet", {
      methods: { ping: rpcMethod().noArgs },
    });
    expect("subscribe" in bridgeEdge(quiet, memoryTransport(null).client)).toBe(
      false
    );
  });

  test("dispose removes every handler the server installed", () => {
    const { server, wire } = servedNotes();
    server.dispose();
    expect(wire.handlers.size).toBe(0);
  });

  test("a client with measures records each call", async () => {
    const { wire } = servedNotes();
    const details: MeasureDetail[] = [];
    const measures: Measures = {
      now: () => 0,
      record: (entry) => details.push(entry.detail),
    };
    const client = bridgeEdge(notes, wire.client, { measures });
    await client.count();
    await client.rows({ sessionId: "boom", start: 0 }).catch(() => {});
    expect(details).toEqual([
      {
        edge: "notes",
        failureCode: null,
        kind: "rpc",
        method: "count",
        ok: true,
      },
      {
        edge: "notes",
        failureCode: "edge/handler-failed",
        kind: "rpc",
        method: "rows",
        ok: false,
      },
    ]);
  });
});

describe("validators", () => {
  test("rpc validators are Standard Schema v1 values from vendor dune", () => {
    const schema = rpcObject({ id: rpcString() });
    expect(schema["~standard"].version).toBe(1);
    expect(schema["~standard"].vendor).toBe("dune");
    expect(schema["~standard"].validate({ id: "a" })).toEqual({
      value: { id: "a" },
    });
    expect(schema["~standard"].validate({ id: 1 })).toEqual({
      issues: [{ message: "must be string, got number", path: ["id"] }],
    });
  });
});

// The sinks render events go to: OTLP protobuf spans over fetch, port messages, and a session's composition.
import { afterEach, expect, test } from "bun:test";

import type { RenderEvent } from "@usespice/core";

import { APP_ID_DEFINE, RENDER_TRACE_MESSAGE, TELEMETRY_DEFINE } from "@/brand";
import { encodeOtlpTraces } from "@/tracing/otlp";
import { otlpSink } from "@/tracing/otlp-sink";
import { portSink } from "@/tracing/port-sink";
import { sessionTracing } from "@/tracing/session";

afterEach(() => {
  Reflect.deleteProperty(globalThis, APP_ID_DEFINE);
  Reflect.deleteProperty(globalThis, TELEMETRY_DEFINE);
});

const subject = {
  boundary: "view:chat",
  budgetId: "workspace:chat",
  entrypoint: "view:chat",
  link: 'workspace:view:chat?{"id":"a"}',
  slot: "workspace",
} as const;
const rendered: RenderEvent = {
  ...subject,
  actualMs: 4,
  baseMs: 3,
  budgetMs: 2,
  kind: "render",
  overBudget: true,
  phase: "mount",
  startMs: 10,
};
const shown: RenderEvent = {
  ...subject,
  atMs: 1,
  id: 1,
  kind: "fallback-shown",
};

/** Protobuf wire format back into fields: just enough to check what the encoder wrote. */
interface Field {
  readonly field: number;
  readonly bytes: Uint8Array;
  readonly number: bigint;
}
const fieldsOf = (bytes: Uint8Array): Field[] => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fields: Field[] = [];
  let at = 0;
  const varint = () => {
    let value = 0n;
    let scale = 1n;
    let byte = 0x80;
    while (byte >= 0x80) {
      byte = bytes[at] ?? 0;
      at += 1;
      value += BigInt(byte % 0x80) * scale;
      scale *= 0x80n;
    }
    return value;
  };
  while (at < bytes.length) {
    const tag = Number(varint());
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (wire === 0) {
      fields.push({ bytes: new Uint8Array(), field, number: varint() });
    } else if (wire === 1) {
      fields.push({
        bytes: bytes.slice(at, at + 8),
        field,
        number: view.getBigUint64(at, true),
      });
      at += 8;
    } else {
      const length = Number(varint());
      fields.push({ bytes: bytes.slice(at, at + length), field, number: 0n });
      at += length;
    }
  }
  return fields;
};
const all = (bytes: Uint8Array, field: number) =>
  fieldsOf(bytes)
    .filter((entry) => entry.field === field)
    .map((entry) => entry.bytes);
const one = (bytes: Uint8Array, field: number) =>
  all(bytes, field)[0] ?? new Uint8Array();
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
/** An attribute's value: a string, a boolean or a double (`AnyValue` fields 1, 2 and 4). */
const valueOf = (bytes: Uint8Array): string | boolean | number => {
  const [value] = fieldsOf(bytes);
  if (value?.field === 1) {
    return text(value.bytes);
  }
  if (value?.field === 2) {
    return value.number === 1n;
  }
  return new DataView(value?.bytes.buffer ?? new ArrayBuffer(8)).getFloat64(
    0,
    true
  );
};
const attributeOf = (bytes: Uint8Array) =>
  [text(one(bytes, 1)), valueOf(one(bytes, 2))] as const;

test("renders encode as OTLP spans under the service, with spice attributes", () => {
  const body = encodeOtlpTraces([shown, rendered], "notes");
  expect(body).not.toBeNull();
  const resourceSpans = one(body ?? new Uint8Array(), 1);
  const resource = one(resourceSpans, 1);
  expect(all(resource, 1).map(attributeOf)).toEqual([
    ["service.name", "notes"],
  ]);
  const scopeSpans = one(resourceSpans, 2);
  expect(text(one(one(scopeSpans, 1), 1))).toBe("spice");
  const spans = all(scopeSpans, 2);
  expect(spans).toHaveLength(1);
  const [span = new Uint8Array()] = spans;
  expect(text(one(span, 5))).toBe("render view:chat");
  expect(one(span, 1)).toHaveLength(16);
  expect(one(span, 2)).toHaveLength(8);
  const [start, end] = [7, 8].map(
    (field) =>
      fieldsOf(span).find((entry) => entry.field === field)?.number ?? 0n
  );
  expect((end ?? 0n) - (start ?? 0n)).toBe(4_000_000n);
  expect(Object.fromEntries(all(span, 9).map(attributeOf))).toEqual({
    "spice.base_ms": 3,
    "spice.boundary": "view:chat",
    "spice.budget_id": "workspace:chat",
    "spice.budget_ms": 2,
    "spice.entrypoint": "view:chat",
    "spice.link": 'workspace:view:chat?{"id":"a"}',
    "spice.over_budget": true,
    "spice.phase": "mount",
    "spice.slot": "workspace",
  });
  expect(encodeOtlpTraces([shown], "notes")).toBeNull();
});

test("the OTLP sink posts protobuf to the collector, named after the stamped app id", async () => {
  Object.assign(globalThis, {
    [APP_ID_DEFINE]: "notes",
    [TELEMETRY_DEFINE]: true,
  });
  const posts: { url: string; init: RequestInit | undefined }[] = [];
  const sink = otlpSink({
    endpoint: "http://collector/v1/traces",
    fetch: Object.assign(
      (url: string | URL | Request, init?: RequestInit) => {
        posts.push({ init, url: String(url) });
        return Promise.resolve(new Response());
      },
      { preconnect: fetch.preconnect }
    ),
  });
  sink.record(rendered);
  await sink.flush();
  expect(posts).toHaveLength(1);
  expect(posts[0]?.url).toBe("http://collector/v1/traces");
  expect(posts[0]?.init?.headers).toEqual({
    "content-type": "application/x-protobuf",
  });
  const body = posts[0]?.init?.body;
  const resource = one(
    one(body instanceof Uint8Array ? body : new Uint8Array(), 1),
    1
  );
  expect(all(resource, 1).map(attributeOf)).toEqual([
    ["service.name", "notes"],
  ]);
  await sink.flush();
  expect(posts).toHaveLength(1);
});

test("a build stamped with telemetry off gets an OTLP sink that sends nothing", async () => {
  Object.assign(globalThis, { [TELEMETRY_DEFINE]: false });
  let posted = 0;
  const sink = otlpSink({
    endpoint: "http://collector/v1/traces",
    fetch: Object.assign(
      () => {
        posted += 1;
        return Promise.resolve(new Response());
      },
      { preconnect: fetch.preconnect }
    ),
  });
  sink.record(rendered);
  await sink.flush();
  expect(posted).toBe(0);
});

test("the port sink posts a task's events as one message", async () => {
  const messages: unknown[] = [];
  const sink = portSink({ postMessage: (message) => messages.push(message) });
  sink.record(shown);
  sink.record(rendered);
  expect(messages).toEqual([]);
  await Promise.resolve();
  expect(messages).toEqual([
    { events: [shown, rendered], type: RENDER_TRACE_MESSAGE },
  ]);
});

test("a session traces only the loads its sample rate picks", () => {
  const port = { postMessage: (): undefined => undefined };
  expect(sessionTracing({ port, sampleRate: 0.25 }, () => 0.5)).toBeNull();
  expect(sessionTracing({ port, sampleRate: 0.25 }, () => 0.1)).not.toBeNull();
  expect(() => sessionTracing({ port, sampleRate: 0 })).toThrow(
    "The render trace session record is not a sampled session"
  );
  expect(() => sessionTracing(true)).toThrow(TypeError);
});

test("tile and RPC traces encode into the same OTLP batch", async () => {
  const posts: Uint8Array[] = [];
  const sink = otlpSink({
    endpoint: "http://collector/v1/traces",
    fetch: Object.assign(
      (_url: string | URL | Request, init?: RequestInit) => {
        if (init?.body instanceof Uint8Array) {
          posts.push(init.body);
        }
        return Promise.resolve(new Response());
      },
      { preconnect: fetch.preconnect }
    ),
    serviceName: "notes",
  });
  sink.recordTileTrace({
    boundary: 'view:tab#workspace:view:tab?{"id":"a"}',
    commitMs: 14,
    kind: "open",
    link: 'workspace:view:tab?{"id":"a"}',
    presentedMs: 20,
    startMs: 10,
    tilesetId: "row",
  });
  sink.recordRpcTrace({
    dropped: 2,
    rpc: [
      {
        durationMs: 7,
        edge: "notes",
        failureCode: "notes/missing",
        method: "get",
        ok: false,
        startMs: 11,
      },
    ],
  });
  await sink.flush();
  expect(posts).toHaveLength(1);
  const scopeSpans = one(one(posts[0] ?? new Uint8Array(), 1), 2);
  const spans = all(scopeSpans, 2);
  expect(spans).toHaveLength(2);
  expect(text(one(spans[0] ?? new Uint8Array(), 5))).toBe(
    'tile open view:tab#workspace:view:tab?{"id":"a"}'
  );
  expect(
    Object.fromEntries(all(spans[0] ?? new Uint8Array(), 9).map(attributeOf))
  ).toEqual({
    "spice.boundary": 'view:tab#workspace:view:tab?{"id":"a"}',
    "spice.commit_ms": 14,
    "spice.presented_ms": 20,
    "spice.tile.action": "open",
    "spice.tileset_id": "row",
  });
  expect(text(one(spans[1] ?? new Uint8Array(), 5))).toBe("rpc notes.get");
  expect(
    Object.fromEntries(all(spans[1] ?? new Uint8Array(), 9).map(attributeOf))
  ).toEqual({
    "spice.rpc.dropped": 2,
    "spice.rpc.edge": "notes",
    "spice.rpc.failure_code": "notes/missing",
    "spice.rpc.method": "get",
    "spice.rpc.ok": false,
  });
});

test("a host's sampling decision is final, otherwise the session draws exactly once", () => {
  let draws = 0;
  const random = () => {
    draws += 1;
    return 0.9;
  };
  expect(
    sessionTracing({ sampleRate: 0.1, sampled: true }, random)
  ).not.toBeNull();
  expect(sessionTracing({ sampleRate: 1, sampled: false }, random)).toBeNull();
  expect(draws).toBe(0);
  expect(sessionTracing({ sampleRate: 0.1 }, random)).toBeNull();
  expect(draws).toBe(1);
  expect(() => sessionTracing({ sampleRate: 1, sampled: 1 })).toThrow(
    TypeError
  );
});

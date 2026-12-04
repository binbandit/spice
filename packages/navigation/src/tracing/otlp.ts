import type { RenderEvent } from "@usespice/core";

import { TRACE_ATTRIBUTE_PREFIX } from "@/brand";
import { ProtoWriter } from "@/tracing/proto-writer";

// OTLP trace protobuf field numbers (opentelemetry/proto/trace/v1 and common/v1).
const REQUEST_RESOURCE_SPANS = 1;
const RESOURCE = 1;
const RESOURCE_SCOPE_SPANS = 2;
const RESOURCE_ATTRIBUTES = 1;
const SCOPE = 1;
const SCOPE_SPANS = 2;
const SCOPE_NAME = 1;
const SPAN_TRACE_ID = 1;
const SPAN_ID = 2;
const SPAN_NAME = 5;
const SPAN_KIND = 6;
const SPAN_START = 7;
const SPAN_END = 8;
const SPAN_ATTRIBUTES = 9;
const SPAN_KIND_INTERNAL = 1;
const KEY = 1;
const VALUE = 2;
const STRING_VALUE = 1;
const BOOL_VALUE = 2;
const DOUBLE_VALUE = 4;

type Attribute = readonly [key: string, value: string | number | boolean];

const attribute = ([key, value]: Attribute): ProtoWriter => {
  const any = new ProtoWriter();
  if (typeof value === "string") {
    any.string(STRING_VALUE, value);
  } else if (typeof value === "boolean") {
    any.bool(BOOL_VALUE, value);
  } else {
    any.double(DOUBLE_VALUE, value);
  }
  return new ProtoWriter().string(KEY, key).message(VALUE, any);
};

const randomBytes = (length: number): Uint8Array =>
  crypto.getRandomValues(new Uint8Array(length));

/** `performance.now()` milliseconds as Unix nanoseconds. */
const unixNanos = (ms: number): bigint =>
  BigInt(Math.round((performance.timeOrigin + ms) * 1e6));

const named = (name: string) => `${TRACE_ATTRIBUTE_PREFIX}.${name}`;

interface SpanShape {
  readonly name: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly attributes: readonly Attribute[];
}

const optional = (key: string, value: string | number | null): Attribute[] =>
  value === null ? [] : [[named(key), value]];

const budgetAttributes = (
  budgetMs: number | null,
  overBudget: boolean
): readonly Attribute[] => [
  ...optional("budget_ms", budgetMs),
  [named("over_budget"), overBudget],
];

/** Renders, dismissed fallbacks and the first presentation as spans; other events make none. */
const spanOf = (event: RenderEvent): SpanShape | null => {
  const subject: readonly Attribute[] = [
    [named("boundary"), event.boundary],
    [named("budget_id"), event.budgetId],
    [named("slot"), event.slot],
    ...optional("entrypoint", event.entrypoint),
    ...optional("link", event.link),
  ];
  switch (event.kind) {
    case "render": {
      return {
        attributes: [
          ...subject,
          [named("phase"), event.phase],
          [named("base_ms"), event.baseMs],
          ...budgetAttributes(event.budgetMs, event.overBudget),
        ],
        endMs: event.startMs + event.actualMs,
        name: `render ${event.boundary}`,
        startMs: event.startMs,
      };
    }
    case "fallback-dismissed": {
      return {
        attributes: [
          ...subject,
          ...budgetAttributes(event.budgetMs, event.overBudget),
        ],
        endMs: event.atMs,
        name: `loading ${event.boundary}`,
        startMs: event.atMs - event.durationMs,
      };
    }
    case "first-presented": {
      return {
        attributes: subject,
        endMs: event.atMs,
        name: "first presented",
        startMs: event.startMs,
      };
    }
    default: {
      return null;
    }
  }
};

const encodeSpan = (span: SpanShape): ProtoWriter => {
  const writer = new ProtoWriter()
    .bytes(SPAN_TRACE_ID, randomBytes(16))
    .bytes(SPAN_ID, randomBytes(8))
    .string(SPAN_NAME, span.name)
    .varint(SPAN_KIND, SPAN_KIND_INTERNAL)
    .fixed64(SPAN_START, unixNanos(span.startMs))
    .fixed64(SPAN_END, unixNanos(span.endMs));
  for (const entry of span.attributes) {
    writer.message(SPAN_ATTRIBUTES, attribute(entry));
  }
  return writer;
};

/**
 * Render events as an OTLP `ExportTraceServiceRequest` (protobuf): one span per render, dismissed fallback and
 * first presentation, under a resource named `serviceName`. Null when no event makes a span.
 */
export const encodeOtlpTraces = (
  events: readonly RenderEvent[],
  serviceName: string
): Uint8Array<ArrayBuffer> | null => {
  const spans = events.flatMap((event) => {
    const span = spanOf(event);
    return span === null ? [] : [span];
  });
  if (spans.length === 0) {
    return null;
  }
  const scopeSpans = new ProtoWriter().message(
    SCOPE,
    new ProtoWriter().string(SCOPE_NAME, TRACE_ATTRIBUTE_PREFIX)
  );
  for (const span of spans) {
    scopeSpans.message(SCOPE_SPANS, encodeSpan(span));
  }
  const resource = new ProtoWriter().message(
    RESOURCE_ATTRIBUTES,
    attribute(["service.name", serviceName])
  );
  const resourceSpans = new ProtoWriter()
    .message(RESOURCE, resource)
    .message(RESOURCE_SCOPE_SPANS, scopeSpans);
  return new ProtoWriter()
    .message(REQUEST_RESOURCE_SPANS, resourceSpans)
    .finish();
};

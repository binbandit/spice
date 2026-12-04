import { otlpSink } from "@/tracing/otlp-sink";
import type { MessageTarget } from "@/tracing/port-sink";
import { portSink } from "@/tracing/port-sink";
import type { RenderSink } from "@/tracing/types";

/**
 * What a host sets as `globalThis[Symbol.for("spice.render-trace.session")]` before the app loads, to collect its
 * render traces without the app opting in: a port to post events to, a collector to send spans to, or both.
 */
export interface RenderTraceSession {
  /** The share of app loads that trace, in (0, 1]. */
  readonly sampleRate: number;
  readonly port?: MessageTarget;
  /** An OTLP/HTTP traces URL; the spans' service is `serviceName`, or the stamped app id. */
  readonly endpoint?: string;
  readonly serviceName?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export class RenderTraceSessionError extends TypeError {
  override readonly name = "RenderTraceSessionError";

  constructor(problem: string) {
    super(`The render trace session record ${problem}`);
  }
}

const isTarget = (value: unknown): value is MessageTarget =>
  typeof value === "object" &&
  value !== null &&
  "postMessage" in value &&
  typeof value.postMessage === "function";

const isHeaders = (value: unknown): value is Record<string, string> =>
  typeof value === "object" &&
  value !== null &&
  Object.values(value).every((header) => typeof header === "string");

const sampled = (rate: unknown): rate is number =>
  typeof rate === "number" && rate > 0 && rate <= 1;

/**
 * The sink a session asks for, or null when this load is sampled out; a malformed session throws
 * `RenderTraceSessionError`.
 */
export const sessionTracing = (
  session: unknown,
  random: () => number = Math.random
): RenderSink | null => {
  const field = (name: string): unknown =>
    typeof session === "object" && session !== null
      ? Object.getOwnPropertyDescriptor(session, name)?.value
      : undefined;
  const sampleRate = field("sampleRate");
  const port = field("port");
  const endpoint = field("endpoint");
  const serviceName = field("serviceName");
  const headers = field("headers");
  if (!sampled(sampleRate)) {
    throw new RenderTraceSessionError("is not a sampled session");
  }
  if (port !== undefined && !isTarget(port)) {
    throw new RenderTraceSessionError("has a port that cannot postMessage");
  }
  if (endpoint !== undefined && typeof endpoint !== "string") {
    throw new RenderTraceSessionError("has an endpoint that is not a string");
  }
  if (serviceName !== undefined && typeof serviceName !== "string") {
    throw new RenderTraceSessionError("has a serviceName that is not a string");
  }
  if (headers !== undefined && !isHeaders(headers)) {
    throw new RenderTraceSessionError("has headers that are not all strings");
  }
  if (random() >= sampleRate) {
    return null;
  }
  const sinks: readonly RenderSink[] = [
    ...(port === undefined ? [] : [portSink(port)]),
    ...(endpoint === undefined
      ? []
      : [
          otlpSink({
            endpoint,
            ...(serviceName === undefined ? {} : { serviceName }),
            ...(headers === undefined ? {} : { headers }),
          }),
        ]),
  ];
  return {
    record: (event) => {
      for (const sink of sinks) {
        sink.record(event);
      }
    },
  };
};

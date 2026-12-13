import type { RenderEvent } from "@usespice/core";

import { appId } from "@/app-identity";
import { stampedTelemetry } from "@/brand";
import type { FlushableSink } from "@/tracing/flushable";
import { encodeOtlpTraces } from "@/tracing/otlp";
import type { RpcTrace } from "@/tracing/rpc-measure-tap";
import type { TileTrace } from "@/tracing/tile-trace";

export interface OtlpSinkOptions {
  /** The collector's OTLP/HTTP traces URL, e.g. `http://localhost:4318/v1/traces`. */
  readonly endpoint: string;
  /** The `service.name` resource attribute; defaults to the app id stamped from `spice.config.mjs`. */
  readonly serviceName?: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** How long events gather before a post (default 5000 ms); a hidden page posts at once. */
  readonly flushMs?: number;
  readonly fetch?: typeof fetch;
}

/** A flushable OTLP sink that also accepts tile and RPC traces in the same batch. */
export interface OtlpSink extends FlushableSink {
  readonly recordTileTrace: (trace: TileTrace) => void;
  readonly recordRpcTrace: (trace: RpcTrace) => void;
}

const inert: OtlpSink = {
  flush: () => Promise.resolve(),
  record: (): undefined => undefined,
  recordRpcTrace: (): undefined => undefined,
  recordTileTrace: (): undefined => undefined,
};

/**
 * Posts renders, dismissed loading fallbacks, tile traces and RPC traces to an OpenTelemetry collector as
 * protobuf spans. Best effort: a failed post drops its batch. A build stamped with `telemetry: false` gets a
 * sink that sends nothing; an unstamped build needs `serviceName` (otherwise `appId()` throws
 * `SpiceAppIdNotStampedError`).
 */
export const otlpSink = (options: OtlpSinkOptions): OtlpSink => {
  if (stampedTelemetry() === false) {
    return inert;
  }
  const serviceName = options.serviceName ?? appId();
  const post = options.fetch ?? fetch;
  const flushMs = options.flushMs ?? 5000;
  let batch: RenderEvent[] = [];
  let tileTraces: TileTrace[] = [];
  let rpcTraces: RpcTrace[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const schedule = () => {
    timer ??= setTimeout(flush, flushMs);
  };

  const flush = async (): Promise<void> => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    const body = encodeOtlpTraces(batch, serviceName, {
      rpcTraces,
      tileTraces,
    });
    batch = [];
    tileTraces = [];
    rpcTraces = [];
    if (body === null) {
      return;
    }
    try {
      await post(options.endpoint, {
        body,
        headers: {
          ...options.headers,
          "content-type": "application/x-protobuf",
        },
        // Lets a post started as the page goes away finish.
        keepalive: true,
        method: "POST",
      });
    } catch {
      // Telemetry never fails the app; the batch is dropped.
    }
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        flush();
      }
    });
  }

  return {
    flush,
    record: (event) => {
      batch.push(event);
      schedule();
    },
    recordRpcTrace: (trace) => {
      rpcTraces.push(trace);
      schedule();
    },
    recordTileTrace: (trace) => {
      tileTraces.push(trace);
      schedule();
    },
  };
};

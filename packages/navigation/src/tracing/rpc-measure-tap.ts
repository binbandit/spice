import { realClock } from "@usespice/core";
import type { Clock, Measures, RpcMeasure } from "@usespice/core";
import type { Disposable } from "@usespice/scheduling";

const RPC_LIMIT = 64;

export interface TraceRpcMeasure extends Pick<
  RpcMeasure,
  "edge" | "method" | "ok" | "failureCode"
> {
  readonly startMs: number;
  readonly durationMs: number;
}

export interface RpcTrace {
  readonly rpc: readonly TraceRpcMeasure[];
  readonly dropped: number;
}

export interface RpcMeasureTap extends Measures {
  readonly active: boolean;
  /** Begin a fresh trace, delivering any previous trace first. */
  readonly start: () => void;
  /** Reset the quiet timer on non-RPC activity. */
  readonly touch: () => void;
  readonly finish: () => void;
}

export interface RpcMeasureOptions {
  readonly clock?: Clock;
  readonly quietMs: number;
  readonly onTrace: (trace: RpcTrace) => void;
}

/** Captures completed RPCs in the current trace without prolonging its lifetime. */
export const createRpcMeasureTap = ({
  clock = realClock,
  quietMs,
  onTrace,
}: RpcMeasureOptions): RpcMeasureTap => {
  let trace: {
    startMs: number;
    rpc: TraceRpcMeasure[];
    dropped: number;
  } | null = null;
  let timer: Disposable | undefined;
  const finish = () => {
    if (trace !== null) {
      timer?.dispose();
      const { rpc, dropped } = trace;
      trace = null;
      onTrace({ rpc, dropped });
    }
  };
  const touch = () => {
    if (trace !== null) {
      timer?.dispose();
      timer = clock.schedule(quietMs, finish);
    }
  };
  return {
    get active() {
      return trace !== null;
    },
    start: () => {
      finish();
      trace = { startMs: clock.monotonicNow(), rpc: [], dropped: 0 };
      touch();
    },
    touch,
    finish,
    now: () => (trace === null ? -1 : clock.monotonicNow()),
    record: ({ startMs, durationMs, detail }) => {
      if (trace === null || detail.kind !== "rpc" || startMs < trace.startMs) {
        return;
      }
      if (trace.rpc.length >= RPC_LIMIT) {
        trace.dropped += 1;
        return;
      }
      const { edge, method, ok, failureCode } = detail;
      trace.rpc.push({ edge, method, ok, failureCode, startMs, durationMs });
    },
  };
};

export interface RpcMeasure {
  readonly kind: "rpc";
  readonly edge: string;
  readonly method: string;
  readonly ok: boolean;
  readonly failureCode: string | null;
}

/** A timing sink; `@usespice/core`'s `Measures` fits it, so one sink can serve stores and edges. */
export interface RpcMeasures {
  /** Sampled once per call. False skips timing and recording. Defaults to true. */
  readonly active?: boolean;
  readonly now: () => number;
  readonly record: (entry: {
    readonly startMs: number;
    readonly durationMs: number;
    readonly detail: RpcMeasure;
  }) => void;
}

import type { RenderSink } from "@/tracing/types";

/** A sink that batches: `flush()` sends what it holds now and settles once that is sent. */
export interface FlushableSink extends RenderSink {
  readonly flush: () => Promise<void>;
}

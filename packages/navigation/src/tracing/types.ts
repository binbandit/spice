import type { RenderEvent } from "@usespice/core";

/** Where render events go: `otlpSink` and `portSink` from `@usespice/navigation/tracing`, or anything of this shape. */
export interface RenderSink {
  readonly record: (event: RenderEvent) => void;
}

/** Per budget id (`<slot>:<feature>[/<segments>]`), the milliseconds a render or a loading fallback may take. */
export type RenderBudgets = Readonly<Record<string, number>>;

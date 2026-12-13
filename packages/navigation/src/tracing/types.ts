import type { RenderEvent, RenderSubject } from "@usespice/core";

import type { TileFocusChange } from "@/tracing/tile-trace";

/** Where render events go: `otlpSink` and `portSink` from `@usespice/navigation/tracing`, or anything of this shape. */
export interface RenderSink {
  readonly record: (event: RenderEvent) => void;
  readonly tileCommit?: (
    subject: RenderSubject,
    phase: "mount" | "update" | "nested-update",
    commitMs: number
  ) => void;
  readonly tileFocus?: (
    tilesetId: string,
    change: TileFocusChange | null
  ) => void;
}

/** Per budget id (`<slot>:<feature>[/<segments>]`), the milliseconds a render or a loading fallback may take. */
export type RenderBudgets = Readonly<Record<string, number>>;

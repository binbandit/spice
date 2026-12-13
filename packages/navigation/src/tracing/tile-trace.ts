import type { RenderSink } from "@/tracing/types";

export interface TileFocusChange {
  readonly kind: "activate" | "open";
  readonly link: string;
  readonly boundary: string;
}

export interface TileTrace extends TileFocusChange {
  readonly tilesetId: string;
  readonly startMs: number;
  readonly commitMs: number;
  readonly presentedMs: number;
}

export interface TileTraceOptions {
  readonly onTrace: (trace: TileTrace) => void;
  /** Include focusing a tab that was present or kept. Defaults to opens only. */
  readonly tileActivations?: boolean;
  /** Use the host's next animation frame by default. Null uses React's commit time. */
  readonly requestFrame?: ((callback: FrameRequestCallback) => void) | null;
  /** Also deliver ordinary render events to this sink. */
  readonly sink?: RenderSink;
}

/** Join the latest focus in each shown row to the exact view that React committed. */
export const createTileTraceSink = (options: TileTraceOptions): RenderSink => {
  const pending = new Map<
    string,
    TileFocusChange & { readonly startMs: number }
  >();
  const frame =
    options.requestFrame === undefined
      ? globalThis.requestAnimationFrame?.bind(globalThis)
      : options.requestFrame;
  return {
    tileFocus: (id, change) => {
      if (
        change === null ||
        (change.kind === "activate" && options.tileActivations !== true)
      ) {
        pending.delete(id);
      } else {
        pending.set(id, { ...change, startMs: performance.now() });
      }
    },
    record: (event) => options.sink?.record(event),
    tileCommit: (event, phase, commitMs) => {
      for (const [tilesetId, focus] of pending) {
        if (
          event.link !== focus.link ||
          event.boundary !== focus.boundary ||
          (focus.kind === "open" && phase !== "mount")
        ) {
          continue;
        }
        pending.delete(tilesetId);
        const present = (presentedMs: number) => {
          try {
            options.onTrace({ ...focus, tilesetId, commitMs, presentedMs });
          } catch (error) {
            reportError(error);
          }
        };
        if (frame) {
          frame(present);
        } else {
          present(commitMs);
        }
      }
    },
  };
};

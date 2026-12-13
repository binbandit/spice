import { SLOW_FRAME_PREFIX } from "@/brand";

const SLOW_FRAME_MS = 50;
const SLOW_FRAME_EVERY_MS = 60_000;

/** All loops armed by one policy share the same reporting window. */
export const createSlowFrameRecorder = (name: string) => {
  let lastSlowMs: number | null = null;
  return (start: number, duration: number) => {
    if (
      duration <= SLOW_FRAME_MS ||
      (lastSlowMs !== null && start - lastSlowMs < SLOW_FRAME_EVERY_MS)
    ) {
      return;
    }
    lastSlowMs = start;
    try {
      globalThis.performance?.measure?.(`${SLOW_FRAME_PREFIX}${name}`, {
        start,
        duration,
      });
    } catch {
      // A host that rejects timeline entries must not stop the loop.
    }
  };
};

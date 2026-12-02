import { brandedSymbol } from "@/brand";
import type { CommitKind } from "@/store/types";

// One flush runs at a time and every publish inside it joins it. Derived stores defer their own publish to the
// end of the flush, so a change that reaches them along several paths publishes once, and as a transition only
// when every commit that caused it was one.
let flushing = false;
let transitionOnly = true;
const deferred: (() => void)[] = [];

let batchQueue: (() => void)[] | null = null;

const noFailure: unique symbol = Symbol(brandedSymbol("flush.noFailure"));

/** Runs and clears the queue (work may queue more; the iterator picks it up) and returns the first error. */
const drain = (queue: (() => void)[]): unknown => {
  // Most flushes defer nothing; skip the iterator and the length write on the hot publish path.
  if (queue.length === 0) {
    return noFailure;
  }
  let failure: unknown = noFailure;
  for (const work of queue) {
    try {
      work();
    } catch (error) {
      if (failure === noFailure) {
        failure = error;
      }
    }
  }
  queue.length = 0;
  return failure;
};

/**
 * Runs `run` inside the active flush, or opens one. A default commit makes the whole flush default; `null` (a batch
 * draining) counts as neither kind, so a batch inside a transition flush keeps it a transition. The first error wins.
 */
export const inFlush = <R>(kind: CommitKind | null, run: () => R): R => {
  if (flushing) {
    if (kind === "default") {
      transitionOnly = false;
    }
    return run();
  }
  flushing = true;
  transitionOnly = kind !== "default";
  let value: R;
  try {
    value = run();
  } catch (error) {
    drain(deferred);
    flushing = false;
    throw error;
  }
  const failure = drain(deferred);
  flushing = false;
  if (failure !== noFailure) {
    throw failure;
  }
  return value;
};

/** Queues `run` for the end of the active flush; callers must be inside one. */
export const deferToFlushEnd = (run: () => void): void => {
  deferred.push(run);
};

/** The kind a derived publish takes at the end of the active flush. */
export const flushCommitKind = (): CommitKind =>
  transitionOnly ? "transition" : "default";

/** Hands a default publish to the active batch; false when no batch is open. */
export const deferToBatch = (publish: () => void): boolean => {
  if (batchQueue === null) {
    return false;
  }
  batchQueue.push(publish);
  return true;
};

/**
 * Defers every default publish made inside `run` to its end, then publishes each written store once, in one
 * flush. Transition writes keep their own microtask. Nested batches join the outermost one. A throwing `run`
 * still publishes what it wrote, and its error wins over any publish error.
 */
export const batch = <R>(run: () => R): R => {
  if (batchQueue !== null) {
    return run();
  }
  const queue: (() => void)[] = [];
  batchQueue = queue;
  let value: R;
  try {
    value = run();
  } catch (error) {
    batchQueue = null;
    try {
      inFlush(null, () => drain(queue));
    } catch {
      // the callback's error is the one to report
    }
    throw error;
  }
  batchQueue = null;
  const failure = inFlush(null, () => drain(queue));
  if (failure !== noFailure) {
    throw failure;
  }
  return value;
};

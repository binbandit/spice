import type { CommitKind } from "@/store/types";

// One flush runs at a time and every publish inside it joins it. Derived stores defer their own publish to the
// end of the flush, so a change that reaches them along several paths publishes once, and as a transition only
// when every commit that caused it was one.
let flushing = false;
let transitionOnly = true;
const deferred: (() => void)[] = [];

let batchQueue: (() => void)[] | null = null;

type Outcome<R> =
  | { readonly ok: true; readonly value: R }
  | { readonly ok: false; readonly error: unknown };

/** Runs `run` inside the active flush, or opens one (`null` counts as a default commit). The first error wins. */
export const inFlush = <R>(kind: CommitKind | null, run: () => R): R => {
  if (flushing) {
    if (kind !== "transition") {
      transitionOnly = false;
    }
    return run();
  }
  flushing = true;
  transitionOnly = kind === "transition";
  let outcome: Outcome<R>;
  try {
    outcome = { ok: true, value: run() };
  } catch (error) {
    outcome = { error, ok: false };
  }
  // Deferred work may defer more (derived chains); the array iterator picks those up.
  for (const work of deferred) {
    try {
      work();
    } catch (error) {
      if (outcome.ok) {
        outcome = { error, ok: false };
      }
    }
  }
  deferred.length = 0;
  flushing = false;
  if (!outcome.ok) {
    throw outcome.error;
  }
  return outcome.value;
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

const runAll = (queue: readonly (() => void)[]): Outcome<null> => {
  let outcome: Outcome<null> = { ok: true, value: null };
  for (const publish of queue) {
    try {
      publish();
    } catch (error) {
      if (outcome.ok) {
        outcome = { error, ok: false };
      }
    }
  }
  return outcome;
};

/**
 * Defers every default publish made inside `run` to its end, then publishes each written store once, in one
 * flush. Transition writes keep their own microtask. Nested batches join the outermost one.
 */
export const batch = <R>(run: () => R): R => {
  if (batchQueue !== null) {
    return run();
  }
  const queue: (() => void)[] = [];
  batchQueue = queue;
  let outcome: Outcome<R>;
  try {
    outcome = { ok: true, value: run() };
  } catch (error) {
    outcome = { error, ok: false };
  } finally {
    batchQueue = null;
  }
  const published = inFlush(null, () => runAll(queue));
  if (!outcome.ok) {
    throw outcome.error;
  }
  if (!published.ok) {
    throw published.error;
  }
  return outcome.value;
};

import type { Failure } from "@/store/classified-failure";
import type { ResourceSnapshot, Settled } from "@/store/resource/types";

/** What a resource holds: nothing yet, or a value and when it arrived (for freshness). */
export type Content<T> =
  | { readonly kind: "none" }
  | { readonly kind: "value"; readonly value: T; readonly at: number };

export const nothing: Content<never> = Object.freeze({ kind: "none" });

export const loadingSnapshot = Object.freeze({ status: "loading" } as const);
export const emptySnapshot = Object.freeze({ status: "empty" } as const);

/** The value a snapshot carries: ready values, and the previous value while loading or failed. */
export const valueOf = <T>(snapshot: ResourceSnapshot<T>): T | null => {
  switch (snapshot.status) {
    case "ready": {
      return snapshot.value;
    }
    case "loading":
    case "failed": {
      return snapshot.previous ?? null;
    }
    default: {
      return null;
    }
  }
};

/**
 * The snapshot to show while a read runs, or null to keep the current one. With a value, a loud read shows it as
 * `previous`; with nothing, it shows `loading`, except that re-reading `empty` keeps showing `empty`.
 */
export const readingSnapshot = <T>(
  content: Content<T>,
  current: ResourceSnapshot<T>,
  loud: boolean
): ResourceSnapshot<T> | null => {
  if (content.kind === "none") {
    return current.status === "empty" ? null : loadingSnapshot;
  }
  return loud ? { previous: content.value, status: "loading" } : null;
};

/** A ready snapshot of `value`, reusing the shown one when it already shows that value (no publish). */
export const readySnapshot = <T>(
  value: T,
  current: ResourceSnapshot<T>
): Settled<T> =>
  current.status === "ready" && Object.is(current.value, value)
    ? current
    : { status: "ready", value };

export const failedSnapshot = <T>(
  failure: Failure,
  content: Content<T>
): Settled<T> =>
  content.kind === "value"
    ? { failure, previous: content.value, status: "failed" }
    : { failure, status: "failed" };

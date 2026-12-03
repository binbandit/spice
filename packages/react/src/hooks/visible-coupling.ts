import { useLayoutEffect } from "react";
import type { DependencyList, EffectCallback } from "react";

/**
 * Like `useExternalCoupling`, but set up before paint and torn down while an `<Activity>` hides the component, so
 * it only holds while visible.
 */
export const useVisibleCoupling = (
  effect: EffectCallback,
  deps?: DependencyList
): void => {
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- the effect identity (or the caller's deps) is the dependency
  useLayoutEffect(effect, deps ?? [effect]);
};

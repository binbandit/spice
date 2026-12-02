import { useEffect } from "react";
import type { DependencyList, EffectCallback } from "react";

/**
 * Couples to an external system for as long as `effect` keeps its identity (or `deps` stay equal). Without the
 * React Compiler, memoize `effect` or pass `deps`, or it re-runs on every render.
 */
export const useExternalCoupling = (
  effect: EffectCallback,
  deps?: DependencyList
): void => {
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- the effect identity (or the caller's deps) is the dependency
  useEffect(effect, deps ?? [effect]);
};

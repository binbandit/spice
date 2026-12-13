import { useLayoutEffect } from "react";

/** Couples the current key at layout time while the component is visible. */
export const useVisibleKeyedCoupling = <K>(
  key: K,
  run: (key: K) => (() => void) | void
): void => {
  useLayoutEffect(() => run(key), [key, run]);
};

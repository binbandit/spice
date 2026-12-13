import { useEffect } from "react";

/** Runs a passive effect for the current key, cleaning up when the key or callback changes. */
export const useKeyedCoupling = <K>(
  key: K,
  run: (key: K) => (() => void) | void
): void => {
  useEffect(() => run(key), [key, run]);
};

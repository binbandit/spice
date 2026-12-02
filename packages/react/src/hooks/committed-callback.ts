import { useCallback, useInsertionEffect, useRef } from "react";

/**
 * A function with one identity for the component's lifetime that always calls the latest committed `fn`, so
 * long-lived registrations (guards, subscriptions) never go stale and never re-register.
 */
export const useCommittedCallback = <Args extends unknown[], Result>(
  fn: (...args: Args) => Result
): ((...args: Args) => Result) => {
  const latest = useRef(fn);
  // The earliest point after commit: layout effects and anything later already see this render's `fn`, and a
  // render React throws away never replaces it.
  useInsertionEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
};

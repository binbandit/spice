import { useLayoutEffect } from "react";

/** Runs `fn` after every commit of the calling component, before paint. */
export const useRenderCommitted = (fn: () => void): void => {
  useLayoutEffect(() => {
    fn();
  });
};

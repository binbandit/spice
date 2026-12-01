import type { Implementation } from "@/impl/types";

// The implementer owns this file: map @dune/core, @dune/react and @dune/rpc onto `Implementation`.
export const loadOurs = (): Promise<Implementation> =>
  Promise.reject(
    new Error(
      "not implemented: map @dune/core, @dune/react and @dune/rpc in conformance/src/impl/ours.ts"
    )
  );

import { createTaskBoundaryPolicy } from "@usespice/scheduling";

// The named points where the store runtime defers work, so traces can tell them apart.

/** A store's coalesced transition publish. */
export const notifyBoundary = createTaskBoundaryPolicy({
  boundary: "microtask",
  name: "store.notify",
});

/** The delayed end of a store's observation, so StrictMode double effects and remounts do not restart work. */
export const unobservedBoundary = createTaskBoundaryPolicy({
  boundary: "microtask",
  name: "store.unobserved",
});

/** The same delay for a family member's observation. */
export const memberUnobservedBoundary = createTaskBoundaryPolicy({
  boundary: "microtask",
  name: "store.member-unobserved",
});

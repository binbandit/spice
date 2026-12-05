import type { Implementation } from "@/impl/types";

const implementations = {
  original: async () => {
    const { loadOriginal } = await import("@/impl/original");
    return loadOriginal();
  },
  ours: async () => {
    const { loadOurs } = await import("@/impl/ours");
    return loadOurs();
  },
} as const satisfies Record<
  Implementation["name"],
  () => Promise<Implementation>
>;

const isImplementationName = (name: string): name is Implementation["name"] =>
  Object.hasOwn(implementations, name);

/** The implementation under test, from `SPICE_IMPL=original|ours` (default `ours`). */
export const loadImplementation = (): Promise<Implementation> => {
  // The variable was renamed; a stale DUNE_IMPL would otherwise silently test the default implementation.
  if (
    process.env.DUNE_IMPL !== undefined &&
    process.env.SPICE_IMPL === undefined
  ) {
    throw new Error(
      "DUNE_IMPL is no longer read; set SPICE_IMPL=original|ours"
    );
  }
  const name = process.env.SPICE_IMPL ?? "ours";
  if (!isImplementationName(name)) {
    throw new Error(`SPICE_IMPL must be "original" or "ours", got "${name}"`);
  }
  return implementations[name]();
};

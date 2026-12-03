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

/** The implementation under test, from `ORNI_IMPL=original|ours` (default `ours`). */
export const loadImplementation = (): Promise<Implementation> => {
  const name = process.env.ORNI_IMPL ?? "ours";
  if (!isImplementationName(name)) {
    throw new Error(`ORNI_IMPL must be "original" or "ours", got "${name}"`);
  }
  return implementations[name]();
};

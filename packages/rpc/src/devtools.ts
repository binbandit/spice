import { DEVTOOLS_HOOK_GLOBAL } from "@/brand";

/** What devtools learn about one side of an edge (the hook's `rpc-edge` target). */
export interface EdgeDevtoolsTarget {
  readonly kind: "rpc-edge";
  readonly name: string;
  readonly role: "serve" | "bridge";
  readonly methods: readonly string[];
}

interface Hook {
  readonly version: 1;
  readonly register: (target: EdgeDevtoolsTarget) => () => void;
}

const isHook = (value: unknown): value is Hook =>
  typeof value === "object" &&
  value !== null &&
  "version" in value &&
  value.version === 1 &&
  "register" in value &&
  typeof value.register === "function";

// rpc stays independent of @usespice/core, so it reads the hook itself: the same global, the same version check.
const installedHook = (): Hook | null => {
  const candidate: unknown = Object.getOwnPropertyDescriptor(
    globalThis,
    DEVTOOLS_HOOK_GLOBAL
  )?.value;
  return isHook(candidate) ? candidate : null;
};

/** Registers an edge side with devtools when a hook is installed; the release is null otherwise. */
export const registerEdge = (target: EdgeDevtoolsTarget): (() => void) | null =>
  installedHook()?.register(target) ?? null;

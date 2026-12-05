// What the hook can receive, typed by `@usespice/core` but checked by shape: some packages register without depending
// on core (rpc reads the hook global itself), and an unknown kind or a malformed target is ignored.
import type { AppTarget, DevtoolsTarget, RpcEdgeTarget } from "@usespice/core";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isStringList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isOptionalFunction = (value: unknown): boolean =>
  value === undefined || typeof value === "function";

const isCoreTarget = (value: Record<string, unknown>): boolean => {
  switch (value.kind) {
    case "store": {
      return (
        typeof value.name === "string" &&
        isRecord(value.store) &&
        typeof value.subscribers === "function"
      );
    }
    case "derived-store": {
      return (
        typeof value.name === "string" &&
        isRecord(value.store) &&
        typeof value.inspect === "function" &&
        typeof value.dependencies === "function"
      );
    }
    case "stores": {
      return (
        Array.isArray(value.declarations) &&
        typeof value.declaredAt === "function"
      );
    }
    default: {
      return false;
    }
  }
};

/** Narrows what a hook received to a target the collector understands. */
export const asDevtoolsTarget = (value: unknown): DevtoolsTarget | null => {
  if (!isRecord(value)) {
    return null;
  }
  if (isCoreTarget(value)) {
    return value as unknown as DevtoolsTarget;
  }
  if (
    value.kind === "rpc-edge" &&
    typeof value.name === "string" &&
    (value.role === "serve" || value.role === "bridge") &&
    isStringList(value.methods)
  ) {
    return value as unknown as RpcEdgeTarget;
  }
  if (
    value.kind === "app" &&
    typeof value.name === "string" &&
    typeof value.currentLocation === "function" &&
    isOptionalFunction(value.entrypoints) &&
    isOptionalFunction(value.openLocation) &&
    isOptionalFunction(value.watchLocation) &&
    isOptionalFunction(value.budgets) &&
    isOptionalFunction(value.watchRenders)
  ) {
    return value as unknown as AppTarget;
  }
  return null;
};

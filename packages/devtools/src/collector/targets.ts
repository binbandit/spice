// What the hook can receive. Core targets are typed by `@dune/core`; the rest are matched by shape, so packages
// that register them (rpc edges, navigation apps) need no dependency on devtools, and an unknown kind is ignored.
import type { DevtoolsTarget } from "@dune/core";

export interface RpcEdgeTarget {
  readonly kind: "rpc-edge";
  readonly name: string;
  readonly role: string;
  readonly methods: readonly string[];
}

export interface AppEntrypoint {
  readonly id: string;
  readonly surface?: string | null;
}

/** A navigation app: its location, its catalog, and (when it allows it) a way to open a location. */
export interface AppTarget {
  readonly kind: "app";
  readonly name: string;
  readonly currentLocation: () => unknown;
  readonly entrypoints?: () => readonly AppEntrypoint[];
  readonly openLocation?: (location: string) => unknown;
  /** Called when the location changes, so the panel can refresh the app row. */
  readonly watchLocation?: (listener: () => void) => () => void;
}

export type KnownTarget = DevtoolsTarget | RpcEdgeTarget | AppTarget;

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
export const asKnownTarget = (value: unknown): KnownTarget | null => {
  if (!isRecord(value)) {
    return null;
  }
  if (isCoreTarget(value)) {
    return value as unknown as DevtoolsTarget;
  }
  if (
    value.kind === "rpc-edge" &&
    typeof value.name === "string" &&
    typeof value.role === "string" &&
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
    isOptionalFunction(value.watchLocation)
  ) {
    return value as unknown as AppTarget;
  }
  return null;
};

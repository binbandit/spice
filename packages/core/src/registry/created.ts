import { attachMeasures, isMeasurable } from "@/devtools/measures";
import type { Measures } from "@/devtools/measures";
import { StoreGraphError } from "@/registry/store-graph-error";
import type { StoreContext, StoreDeclaration } from "@/registry/types";
import { attachFamilyMeasures, isStoreFamily } from "@/store/family/family";
import { isObject, isPlainObject, isReadableStore } from "@/store/guards";
import type { ReadableStore } from "@/store/types";

/** Registration closes before inspecting the returned store, even if create throws. */
export const createWithScope = (
  { name, scope }: StoreDeclaration,
  create: (context: StoreContext) => unknown,
  deps: StoreContext["deps"],
  ports: StoreContext["ports"]
): { created: unknown; reset: (() => void) | undefined } => {
  let creating = true;
  let reset: (() => void) | undefined;
  const onEndScope = (callback: () => void): void => {
    if (scope === undefined) {
      throw new StoreGraphError(
        `store "${name}" needs a scope to call onEndScope`
      );
    }
    if (!creating || reset !== undefined) {
      throw new StoreGraphError(
        `store "${name}" must call onEndScope once during create`
      );
    }
    reset = callback;
  };
  const context = { deps, name, onEndScope, ports };
  // Keep the enumerable data of existing, unscoped contexts unchanged.
  if (scope === undefined) {
    Object.defineProperty(context, "onEndScope", { enumerable: false });
  }
  try {
    const created = create(context);
    return { created, reset };
  } finally {
    creating = false;
  }
};

// What a declaration's `create` returned: a store, a resource, or a handle object holding stores.
const isPlainContainer = (value: object): boolean =>
  Array.isArray(value) || isPlainObject(value);

const WALK_DEPTH = 4;

/**
 * Visits what a declaration created, descending through plain objects and arrays; `visit` returns true to stop
 * at a value (a store) instead of descending into it.
 */
const walk = (root: unknown, visit: (value: object) => boolean): void => {
  const seen = new Set<object>();
  const step = (value: unknown, depth: number): void => {
    if (!isObject(value) || seen.has(value)) {
      return;
    }
    seen.add(value);
    if (visit(value) || depth === 0 || !isPlainContainer(value)) {
      return;
    }
    for (const child of Object.values(value)) {
      step(child, depth - 1);
    }
  };
  step(root, WALK_DEPTH);
};

/** The store name a created object answers to: its own, its `snapshots`' or its `value`'s. */
export const createdName = (
  value: unknown,
  depth = WALK_DEPTH
): string | null => {
  if (!isObject(value) || depth === 0) {
    return null;
  }
  if ("name" in value && typeof value.name === "string") {
    return value.name;
  }
  return (
    createdName(
      "snapshots" in value ? value.snapshots : undefined,
      depth - 1
    ) ?? createdName("value" in value ? value.value : undefined, depth - 1)
  );
};

/** Its own `dispose`, or (for a handle that is not itself a store) its `value`'s. */
export const createdDisposer = (
  value: unknown,
  depth = WALK_DEPTH
): (() => void) | null => {
  if (!isObject(value) || depth === 0) {
    return null;
  }
  if ("dispose" in value && typeof value.dispose === "function") {
    const { dispose } = value;
    return () => {
      dispose.call(value);
    };
  }
  if ("name" in value && typeof value.name === "string") {
    return null;
  }
  return createdDisposer("value" in value ? value.value : undefined, depth - 1);
};

export const attachMeasuresTo = (
  created: unknown,
  measures: Measures
): void => {
  walk(created, (value) => {
    if (isReadableStore(value)) {
      attachFamilyMeasures(value.get(), measures);
    }
    if (isMeasurable(value)) {
      value[attachMeasures](measures);
      return true;
    }
    return isReadableStore(value);
  });
};

export const familyStoresOf = (created: unknown): ReadableStore<unknown>[] => {
  const stores: ReadableStore<unknown>[] = [];
  walk(created, (value) => {
    if (!isReadableStore(value)) {
      return false;
    }
    if (isStoreFamily(value.get())) {
      stores.push(value);
    }
    return true;
  });
  return stores;
};

/** Runs and clears the disposers, newest first, collecting failures instead of stopping. */
export const runReversed = (disposers: (() => void)[]): unknown[] => {
  const failures: unknown[] = [];
  for (const dispose of disposers.splice(0).toReversed()) {
    try {
      dispose();
    } catch (error) {
      failures.push(error);
    }
  }
  return failures;
};

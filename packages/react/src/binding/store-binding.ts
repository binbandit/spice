import type { ReadableStore } from "@usespice/core";
import { isStoreDeclaration } from "@usespice/core";
import {
  use,
  useContext,
  useEffect,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";

import { Binding } from "@/binding/binding";
import type { ResourceLike } from "@/binding/guards";
import { PendingRead } from "@/binding/pending-read";
import { cellFor, evaluate, show, visible } from "@/binding/shown";
import type { Cell, Equality, Selector } from "@/binding/shown";
import { resolveDeclaration, targetOf } from "@/binding/source";
import type {
  Declared,
  HandleValue,
  ResourceHandle,
  ResourceHandleValue,
  SettledOf,
  StoreHandle,
  StoreValue,
  Target,
} from "@/binding/source";
import { StoresContext } from "@/stores-context";

// Already fulfilled, so `use` returns at once without suspending.
const noWait = Object.assign(Promise.resolve(undefined), {
  status: "fulfilled" as const,
  value: undefined,
});

/**
 * Binds the calling component to a target. Each render shows one reading (one snapshot). A changed selector includes
 * skipped deliveries, except a transition that other readers still wait for, and a changed store reads fresh.
 */
export const useBoundValue = (
  target: Target,
  selector: Selector | undefined,
  equals: Equality | undefined
): unknown => {
  const [state, setCell] = useState<Cell>(() => ({
    ahead: null,
    now: evaluate(target, selector),
  }));
  // `setCell` never changes identity, so this is one binding per component.
  const binding = useMemo(() => new Binding(setCell), [setCell]);
  const cell = cellFor(state, target, selector);
  const reading = visible(cell);
  const shown = show(reading, selector, equals);
  const { snapshot, store, version } = reading;

  useInsertionEffect(() => binding.hold(store), [binding, store]);
  useInsertionEffect(() => {
    binding.commit(target, selector, equals, state, cell, version, shown);
  }, [binding, target, selector, equals, state, cell, version, shown]);
  useLayoutEffect(() => {
    binding.catchUp(state, shown);
  }, [binding, state, shown]);
  useEffect(() => binding.observe(store), [binding, store]);

  // `use` runs on every render, so a render that suspended and one that resumes call the same hooks in order.
  const settled = use(
    snapshot instanceof PendingRead ? snapshot.thenable : noWait
  );
  const { result } = shown;
  if (result.kind === "pending") {
    return selector === undefined ? settled : selector(settled);
  }
  if (result.kind === "error") {
    throw result.error;
  }
  return result.value;
};

type Equals<T> = (a: T, b: T) => boolean;

/**
 * Reads a resource (as its settled snapshot, suspending on its first load), a store, a `{ value }` handle, or a
 * declaration of one through `StoresProvider`. With a selector it re-renders only when the selection changes
 * (`equals`, default `Object.is`).
 */
export function useStoreValue<
  R extends ResourceLike<unknown>,
  Selected = SettledOf<R>,
>(
  source: Declared<R>,
  selector?: (value: SettledOf<R>) => Selected,
  equals?: Equals<Selected>
): NoInfer<Selected>;
export function useStoreValue<
  S extends ReadableStore<unknown>,
  Selected = StoreValue<S>,
>(
  source: Declared<S>,
  selector?: (value: StoreValue<S>) => Selected,
  equals?: Equals<Selected>
): NoInfer<Selected>;
export function useStoreValue<
  H extends ResourceHandle,
  Selected = ResourceHandleValue<H>,
>(
  source: Declared<H>,
  selector?: (value: ResourceHandleValue<H>) => Selected,
  equals?: Equals<Selected>
): NoInfer<Selected>;
export function useStoreValue<H extends StoreHandle, Selected = HandleValue<H>>(
  source: Declared<H>,
  selector?: (value: HandleValue<H>) => Selected,
  equals?: Equals<Selected>
): NoInfer<Selected>;
export function useStoreValue(
  source: unknown,
  selector?: Selector,
  equals?: Equality
): unknown {
  const registry = useContext(StoresContext);
  const resolved = isStoreDeclaration(source)
    ? resolveDeclaration(registry, source)
    : source;
  return useBoundValue(targetOf(resolved, "useStoreValue"), selector, equals);
}

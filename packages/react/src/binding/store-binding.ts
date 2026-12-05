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
import { evaluate, rebase } from "@/binding/shown";
import type { Equality, Selector, Shown } from "@/binding/shown";
import { resolveDeclaration, storeOf, targetOf } from "@/binding/source";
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
 * Binds the calling component to a target. Each render shows one cell (one snapshot), so a component never tears;
 * a changed selector re-selects the cell's snapshot, and a changed store reads fresh.
 */
export const useBoundValue = (
  target: Target,
  selector: Selector | undefined,
  equals: Equality | undefined
): unknown => {
  const [cell, setCell] = useState<Shown>(() =>
    evaluate(target, selector, equals, null)
  );
  // `setCell` never changes identity, so this is one binding per component.
  const binding = useMemo(() => new Binding(setCell), [setCell]);
  const store = storeOf(target);
  let shown = cell;
  if (cell.store !== store) {
    shown = evaluate(target, selector, equals, null);
  } else if (cell.selector !== selector) {
    shown = rebase(cell, target, selector, equals);
  }

  useInsertionEffect(() => binding.hold(store), [binding, store]);
  useLayoutEffect(() => {
    binding.settle(target, selector, equals, cell, shown);
  }, [binding, target, selector, equals, cell, shown]);
  useEffect(() => binding.observe(store), [binding, store]);

  // `use` runs on every render, so a render that suspended and one that resumes call the same hooks in order.
  const settled = use(shown.kind === "pending" ? shown.read.thenable : noWait);
  if (shown.kind === "pending") {
    return selector === undefined ? settled : selector(settled);
  }
  if (shown.kind === "error") {
    throw shown.error;
  }
  return shown.value;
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

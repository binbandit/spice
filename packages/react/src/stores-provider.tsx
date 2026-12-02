import type { StoreDeclaration, StoreRegistry } from "@usespice/core";
import { useContext } from "react";
import type { ReactNode } from "react";

import { resolveDeclaration } from "@/binding/source";
import { StoresContext } from "@/stores-context";

/** Makes a registry from `createStores` available to declaration reads below it. */
export const StoresProvider = ({
  stores,
  children,
}: {
  readonly stores: StoreRegistry;
  readonly children?: ReactNode;
}) => <StoresContext value={stores}>{children}</StoresContext>;

/** The object a declaration's `create` returned (commands, member families, value stores). */
export function useStoreHandle<Created>(
  declaration: StoreDeclaration<string, Created>
): Created;
export function useStoreHandle(declaration: StoreDeclaration): unknown {
  return resolveDeclaration(useContext(StoresContext), declaration);
}

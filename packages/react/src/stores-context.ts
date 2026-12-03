import type { StoreRegistry } from "@dune/core";
import { createContext } from "react";

export const StoresContext = createContext<StoreRegistry | null>(null);

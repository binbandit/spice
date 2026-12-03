import type { StoreRegistry } from "@orni/core";
import { createContext } from "react";

export const StoresContext = createContext<StoreRegistry | null>(null);

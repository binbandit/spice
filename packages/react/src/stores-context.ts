import type { StoreRegistry } from "@usespice/core";
import { createContext } from "react";

export const StoresContext = createContext<StoreRegistry | null>(null);

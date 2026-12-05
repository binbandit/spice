import { loadSpice } from "@/impl/spice";
import type { Implementation } from "@/impl/types";

/** Loads the Spice workspace packages under test. */
export const loadImplementation = (): Promise<Implementation> => loadSpice();

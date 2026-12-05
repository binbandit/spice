import { loadImplementation } from "@/impl/select";

/** The Spice implementation under test, loaded once per run. */
export const impl = await loadImplementation();

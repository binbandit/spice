import { loadImplementation } from "@/impl/select";

/** The implementation under test (`SPICE_IMPL`), loaded once per run. */
export const impl = await loadImplementation();

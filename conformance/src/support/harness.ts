import { loadImplementation } from "@/impl/select";

/** The implementation under test (`DUNE_IMPL`), loaded once per run. */
export const impl = await loadImplementation();

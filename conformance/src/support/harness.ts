import { loadImplementation } from "@/impl/select";

/** The implementation under test (`ORNI_IMPL`), loaded once per run. */
export const impl = await loadImplementation();

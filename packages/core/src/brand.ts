// Every brand string this package writes derives from `BRAND`, so renaming the library is a one-line change.
export const BRAND = "spice";

/** The global a devtools agent installs its hook under. */
export const DEVTOOLS_HOOK_GLOBAL = `__${BRAND.toUpperCase()}_DEVTOOLS_HOOK__`;

/** Symbol descriptions read `<brand>.<area>.<name>` in devtools and stack traces. */
export const brandedSymbol = (name: string): string => `${BRAND}.${name}`;

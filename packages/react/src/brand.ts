// Every brand string this package writes derives from `BRAND`, so renaming the library is a one-line change.
export const BRAND = "spice";

/** Symbol descriptions read `<brand>.<area>.<name>` in devtools and stack traces. */
export const brandedSymbol = (name: string): string => `${BRAND}.${name}`;

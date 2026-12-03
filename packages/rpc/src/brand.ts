// Every brand string this package writes derives from `BRAND`, so renaming the library is a one-line change.
export const BRAND = "orni";

/** The Standard Schema vendor of the rpc validators. */
export const SCHEMA_VENDOR = BRAND;

/** Every channel starts with this: `<brand>-rpc:<edge>:...`. */
export const CHANNEL_PREFIX = `${BRAND}-rpc`;

/** The synthetic source of the stack frame a failed call carries: `<brand>-edge:<edge>.<method>:1:1`. */
export const EDGE_FRAME_SOURCE = `${BRAND}-edge`;

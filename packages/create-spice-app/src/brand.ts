// Every brand string this package writes derives from `BRAND`, except the npm scope (`@spice` was taken).
export const BRAND = "spice";

/** The scope of the packages a generated app depends on. */
export const PACKAGE_SCOPE = "@usespice/";

export const CLI_NAME = `create-${BRAND}-app`;

/** The app config a generated app carries (its id stamps the build). */
export const CONFIG_FILE = `${BRAND}.config.mjs`;

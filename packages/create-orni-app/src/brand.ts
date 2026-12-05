// Every brand string this package writes derives from `BRAND`.
export const BRAND = "orni";

/** The scope of the packages a generated app depends on. */
export const PACKAGE_SCOPE = `@${BRAND}/`;

export const CLI_NAME = `create-${BRAND}-app`;

/** The app config a generated app carries (its id stamps the build). */
export const CONFIG_FILE = `${BRAND}.config.mjs`;

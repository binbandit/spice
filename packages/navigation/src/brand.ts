// Every brand string this package writes derives from `BRAND`, so renaming the library is a one-line change.
export const BRAND = "dune";

/** View-transition types read `<brand>:open`, `<brand>:back`, `<brand>:workspace-only`... */
export const VIEW_TRANSITION_PREFIX = BRAND;

/** The attribute naming the slot a DOM subtree renders: `data-<brand>-surface`. */
export const SURFACE_ATTRIBUTE = `data-${BRAND}-surface`;

/** The `<Activity>` name of the workspace home. */
export const HOME_ACTIVITY = `${BRAND}:home`;

/** Validation messages name the framework. */
export const PRODUCT = "Dune";

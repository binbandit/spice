import { CONFIG_FILE, PRODUCT } from "@/brand";

/** The app id was read from a build that was not stamped with one. */
export class SpiceAppIdNotStampedError extends Error {
  // oxlint-disable-next-line unicorn/custom-error-definition -- the product name comes from brand.ts, like the class's
  override readonly name = `${PRODUCT}AppIdNotStampedError`;

  constructor() {
    super(
      `This build has no app id: set app.id in ${CONFIG_FILE}, then spread await spiceDefines(import.meta.dirname) from "@usespice/navigation/build" into your bundler's define, or add spice() from "@usespice/navigation/vite" to the Vite plugins. An app with telemetry: false is stamped without an id, so check telemetryEnabled() before reading it.`
    );
  }
}

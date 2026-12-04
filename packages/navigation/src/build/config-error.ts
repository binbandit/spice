import { PRODUCT } from "@/brand";

/** An app config file that does not say what it must. */
export class SpiceConfigError extends Error {
  override readonly name = `${PRODUCT}ConfigError`;

  constructor(file: string, problem: string) {
    super(`${file} ${problem}`);
  }
}

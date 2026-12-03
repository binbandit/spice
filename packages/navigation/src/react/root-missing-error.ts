import { PRODUCT } from "@/brand";

export class RootMissingError extends Error {
  override readonly name = "RootMissingError";

  constructor(hook: string) {
    super(`${hook} must be called inside <${PRODUCT}.Root>`);
  }
}

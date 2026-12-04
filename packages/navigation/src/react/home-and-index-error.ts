import { PRODUCT } from "@/brand";

/** A home component and a workspace index entrypoint both claim the empty workspace. */
export class HomeAndIndexError extends Error {
  override readonly name = "HomeAndIndexError";
  readonly entrypointId: string;

  constructor(entrypointId: string) {
    super(
      `<${PRODUCT}.Root> received a home prop while "${entrypointId}" is the workspace index. Remove one of the two.`
    );
    this.entrypointId = entrypointId;
  }
}

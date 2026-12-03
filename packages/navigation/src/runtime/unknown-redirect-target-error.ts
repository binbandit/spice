import type { Link } from "@/links/link";

export class UnknownRedirectTargetError extends TypeError {
  override readonly name = "UnknownRedirectTargetError";

  constructor(link: Link) {
    super(
      `A redirect names the ${link.surface} entrypoint "${link.entrypointId}", which is not in the catalog`
    );
  }
}

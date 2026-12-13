import type { Link } from "@/links/link";

export class RedirectTargetFailedError extends Error {
  override readonly name = "RedirectTargetFailedError";
  readonly target: Link;

  constructor(target: Link) {
    super(
      `Could not open redirect target "${target.entrypointId}" on "${target.surface}"`
    );
    this.target = target;
  }
}

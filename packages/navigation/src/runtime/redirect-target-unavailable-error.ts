import type { Link } from "@/links/link";

export class RedirectTargetUnavailableError extends Error {
  override readonly name = "RedirectTargetUnavailableError";
  readonly target: Link;

  constructor(target: Link) {
    super(
      `Unknown or unavailable redirect target "${target.entrypointId}" on "${target.surface}"`
    );
    this.target = target;
  }
}

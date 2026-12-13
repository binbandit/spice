import type { Link } from "@/links/link";

export class RetargetDeclinedError extends Error {
  override readonly name = "RetargetDeclinedError";
  readonly target: Link;

  constructor(target: Link) {
    super(
      `A leave guard declined the redirect to "${target.entrypointId}" on "${target.surface}"`
    );
    this.target = target;
  }
}

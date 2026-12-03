/** A chain of redirects longer than `MAX_REDIRECT_HOPS`; reported, never thrown at the caller of `open`. */
export class RedirectLimitError extends Error {
  override readonly name = "RedirectLimitError";
  readonly hops: number;

  constructor(hops: number) {
    super(
      `Navigation followed ${String(hops)} redirects without reaching a view; check the loaders and resolve hooks for a cycle`
    );
    this.hops = hops;
  }
}

/** Redirects an open follows before giving up. */
export const MAX_REDIRECT_HOPS = 5;

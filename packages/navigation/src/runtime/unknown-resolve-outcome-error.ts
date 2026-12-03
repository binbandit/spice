export class UnknownResolveOutcomeError extends TypeError {
  override readonly name = "UnknownResolveOutcomeError";

  constructor() {
    super(
      "resolve returned something other than undefined, redirect(...), external(...) or handled()"
    );
  }
}

export interface Failure {
  readonly code: string;
  readonly [field: string]: unknown;
}

/** The only error a resource turns into UI state (`failed` or `unavailable`); anything else is a bug and rethrows. */
// oxlint-disable-next-line unicorn/custom-error-definition -- ClassifiedFailure is the public name (spec 3.2)
export class ClassifiedFailure extends Error {
  readonly failure: Failure;

  constructor(
    failure: Failure,
    message: string = failure.code,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = "ClassifiedFailure";
    this.failure = failure;
  }
}

/** A retry policy used up its `maxAttempts`; `cause` is the last attempt's error. */
export class RetryExhaustedError extends Error {
  readonly code = "retry_exhausted";
  readonly policyName: string;
  readonly attempts: number;

  constructor(policyName: string, attempts: number, options?: ErrorOptions) {
    super(
      `Retry exhausted for ${policyName} after ${attempts} attempts`,
      options
    );
    this.name = "RetryExhaustedError";
    this.policyName = policyName;
    this.attempts = attempts;
  }
}

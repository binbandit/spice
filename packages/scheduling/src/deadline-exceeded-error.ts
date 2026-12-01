/** A deadline policy's run took longer than its `timeoutMs`. */
export class DeadlineExceededError extends Error {
  readonly code = "deadline_exceeded";
  readonly policyName: string;

  constructor(policyName: string) {
    super(`Deadline exceeded for ${policyName}`);
    this.name = "DeadlineExceededError";
    this.policyName = policyName;
  }
}

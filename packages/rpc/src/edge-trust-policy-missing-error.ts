/** `serveEdge` was given a method without a handler, or a handler naming a trust policy it was not given. */
export class EdgeTrustPolicyMissingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EdgeTrustPolicyMissingError";
  }
}

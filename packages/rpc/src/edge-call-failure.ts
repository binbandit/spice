/** A failed edge call, on either side: `code` is machine-readable, `detail` is for people. */
// oxlint-disable-next-line unicorn/custom-error-definition -- EdgeCallFailure is the public name (spec 2.9)
export class EdgeCallFailure extends Error {
  readonly code: string;
  readonly detail: string;

  constructor(code: string, detail: string) {
    super(`${code}: ${detail}`);
    this.name = "EdgeCallFailure";
    this.code = code;
    this.detail = detail;
  }
}

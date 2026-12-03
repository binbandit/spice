/** A store graph problem: unknown, duplicate or missing declarations, cycles, or a misnamed created store. */
export class StoreGraphError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoreGraphError";
  }
}

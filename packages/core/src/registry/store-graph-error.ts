/** A problem with store declarations, dependencies, created names or scope registration. */
export class StoreGraphError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoreGraphError";
  }
}

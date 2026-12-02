/** A derived store's read reached itself again, through `path`. */
export class DerivedCycleError extends Error {
  readonly path: readonly string[];

  constructor(path: readonly string[]) {
    super(`derived store cycle: ${path.join(" → ")}`);
    this.name = "DerivedCycleError";
    this.path = path;
  }
}

/** Thrown when a derived `read` writes a store it read (directly, or by a held dependency committing mid-read). */
export class DerivedWriteError extends Error {
  constructor(derived: string, wrote: string) {
    super(
      `derived store "${derived}" wrote to "${wrote}" during read; a read must not write the stores it reads`
    );
    this.name = "DerivedWriteError";
  }
}

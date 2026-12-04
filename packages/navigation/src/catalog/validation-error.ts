import { PRODUCT } from "@/brand";
import { compareText } from "@/catalog/paths";

/** Every problem catalog discovery found, numbered in one message. */
export class CatalogValidationError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    const sorted = problems.toSorted(compareText);
    super(
      [
        `${PRODUCT} entrypoint catalog validation failed with ${sorted.length} error${sorted.length === 1 ? "" : "s"}:`,
        ...sorted.map((problem, index) => `${index + 1}. ${problem}`),
      ].join("\n")
    );
    this.name = "CatalogValidationError";
    this.problems = sorted;
  }
}

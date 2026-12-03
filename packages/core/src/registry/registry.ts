import { runReversed } from "@/registry/created";
import { StoreGraphError } from "@/registry/store-graph-error";
import type { StoreDeclaration, StoreRegistry } from "@/registry/types";

/** The built stores, by declared name. */
export class Registry implements StoreRegistry {
  readonly #built: ReadonlyMap<string, unknown>;
  readonly #disposers: (() => void)[];

  constructor(built: ReadonlyMap<string, unknown>, disposers: (() => void)[]) {
    this.#built = built;
    this.#disposers = disposers;
  }

  get<Created>(declaration: StoreDeclaration<string, Created>): Created;
  get(declaration: StoreDeclaration): unknown {
    if (!this.#built.has(declaration.name)) {
      throw new StoreGraphError(
        `no store is declared with the name "${declaration.name}"`
      );
    }
    return this.#built.get(declaration.name);
  }

  dispose(): void {
    const failures = runReversed(this.#disposers);
    if (failures.length === 1) {
      throw failures[0];
    }
    if (failures.length > 1) {
      throw new AggregateError(
        failures,
        `${failures.length} stores failed to dispose`
      );
    }
  }
}

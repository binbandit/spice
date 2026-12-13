import { runReversed } from "@/registry/created";
import { StoreGraphError } from "@/registry/store-graph-error";
import type { StoreDeclaration, StoreRegistry } from "@/registry/types";
import { batch } from "@/store/flush";

const throwFailures = (failures: unknown[], action: string): void => {
  if (failures.length === 1) {
    throw failures[0];
  }
  if (failures.length > 1) {
    throw new AggregateError(
      failures,
      `${failures.length} stores failed to ${action}`
    );
  }
};

/** The built stores, by declared name. */
export class Registry implements StoreRegistry {
  readonly #built: ReadonlyMap<string, unknown>;
  readonly #disposers: (() => void)[];
  readonly #resets: Map<string, (() => void)[]>;
  #disposed = false;

  constructor(
    built: ReadonlyMap<string, unknown>,
    disposers: (() => void)[],
    resets: Map<string, (() => void)[]>
  ) {
    this.#built = built;
    this.#disposers = disposers;
    this.#resets = resets;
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

  endScope(scope: string): void {
    const resets = this.#resets.get(scope);
    if (resets === undefined) {
      return;
    }
    const failures: unknown[] = [];
    try {
      batch(() => {
        for (const reset of resets.toReversed()) {
          if (this.#disposed) {
            break;
          }
          try {
            reset();
          } catch (error) {
            failures.push(error);
          }
        }
      });
    } catch (error) {
      failures.push(error);
    }
    throwFailures(failures, "end the scope");
  }

  dispose(): void {
    this.#disposed = true;
    this.#resets.clear();
    throwFailures(runReversed(this.#disposers), "dispose");
  }
}

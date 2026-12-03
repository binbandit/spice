import { StoreGraphError } from "@/registry/store-graph-error";
import type { StoreDeclaration } from "@/registry/types";

/** Follows dependencies (sorted) from each unbuilt store in name order until a path closes. */
const cyclePath = (unbuilt: readonly StoreDeclaration[]): string => {
  const dependencies = new Map(
    unbuilt.map((declaration) => [
      declaration.name,
      declaration.dependencies.toSorted(),
    ])
  );
  const path: string[] = [];
  const search = (name: string): string[] | null => {
    const start = path.indexOf(name);
    if (start !== -1) {
      return [...path.slice(start), name];
    }
    path.push(name);
    for (const next of dependencies.get(name) ?? []) {
      const found = dependencies.has(next) ? search(next) : null;
      if (found !== null) {
        return found;
      }
    }
    path.pop();
    return null;
  };
  for (const name of [...dependencies.keys()].toSorted()) {
    const found = search(name);
    if (found !== null) {
      return found.join(" → ");
    }
  }
  return [...dependencies.keys()].join(" → ");
};

const insertSorted = (names: string[], name: string): void => {
  const index = names.findIndex((existing) => existing > name);
  names.splice(index === -1 ? names.length : index, 0, name);
};

/** Dependencies first; among stores that are ready together, by name, so builds are deterministic. */
export const buildOrder = (
  declarations: readonly StoreDeclaration[]
): StoreDeclaration[] => {
  const byName = new Map<string, StoreDeclaration>();
  for (const declaration of declarations) {
    if (byName.has(declaration.name)) {
      throw new StoreGraphError(
        `two stores declare the name "${declaration.name}"`
      );
    }
    byName.set(declaration.name, declaration);
  }
  const waiting = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const declaration of byName.values()) {
    const needs = new Set(declaration.dependencies);
    for (const dependency of needs) {
      if (!byName.has(dependency)) {
        throw new StoreGraphError(
          `store "${declaration.name}" depends on "${dependency}", which is not declared`
        );
      }
      dependents.set(dependency, [
        ...(dependents.get(dependency) ?? []),
        declaration.name,
      ]);
    }
    waiting.set(declaration.name, needs.size);
  }
  const ready = [...waiting]
    .filter(([, count]) => count === 0)
    .map(([name]) => name)
    .toSorted();
  const order: StoreDeclaration[] = [];
  for (let name = ready.shift(); name !== undefined; name = ready.shift()) {
    const declaration = byName.get(name);
    if (declaration !== undefined) {
      order.push(declaration);
    }
    for (const dependent of dependents.get(name) ?? []) {
      const left = (waiting.get(dependent) ?? 0) - 1;
      waiting.set(dependent, left);
      if (left === 0) {
        insertSorted(ready, dependent);
      }
    }
  }
  if (order.length < byName.size) {
    const built = new Set(order);
    throw new StoreGraphError(
      `store dependency cycle: ${cyclePath([...byName.values()].filter((declaration) => !built.has(declaration)))}`
    );
  }
  return order;
};

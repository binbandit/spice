import { devtoolsHook, registerDevtools } from "@/devtools/hook";
import { buildOrder } from "@/registry/build-order";
import {
  attachMeasuresTo,
  createWithScope,
  createdDisposer,
  createdName,
  familyStoresOf,
  runReversed,
} from "@/registry/created";
import { Registry } from "@/registry/registry";
import { StoreGraphError } from "@/registry/store-graph-error";
import type {
  Dependency,
  RegisteredPorts,
  StoreContext,
  StoreDeclaration,
  StoreRegistry,
  StoreSpec,
  StoresOptions,
} from "@/registry/types";
import { disposeFamily } from "@/store/family/family";
import type { ReadableStore, Unsubscribe } from "@/store/types";

interface Declared {
  readonly create: (context: StoreContext) => unknown;
  /** Where `declareStore` ran, captured only while a devtools hook is installed. */
  readonly site: Error | null;
}

const declared = new WeakMap<object, Declared>();

/**
 * Declares a store for `createStores`; the frozen token carries the created type and the ports `create` needs.
 * `create` gets the registered app ports unless it annotates its own; dependencies given as declarations type
 * `deps`.
 */
export function declareStore<
  const Name extends string,
  const Dependencies extends Dependency,
  Created,
  Ports = RegisteredPorts,
>(
  spec: StoreSpec<Name, Dependencies, Created, Ports>
): StoreDeclaration<Name, Created, Ports>;
export function declareStore(
  spec: StoreSpec<string, Dependency, unknown, unknown>
): StoreDeclaration {
  const { scope } = spec;
  if (
    scope !== undefined &&
    (typeof scope !== "string" || scope.trim() === "")
  ) {
    throw new StoreGraphError(`store "${spec.name}" needs a non-empty scope`);
  }
  const declaration: StoreDeclaration = Object.freeze({
    dependencies: Object.freeze(
      spec.dependencies.map((dependency) =>
        typeof dependency === "string" ? dependency : dependency.name
      )
    ),
    kind: "store",
    name: spec.name,
    ...(scope === undefined ? {} : { scope }),
  });
  declared.set(declaration, {
    create: spec.create,
    site: devtoolsHook() === null ? null : new Error(spec.name),
  });
  return declaration;
}

/** True for a token `declareStore` made (a look-alike object is not one). */
export const isStoreDeclaration = (value: unknown): value is StoreDeclaration =>
  typeof value === "object" && value !== null && declared.has(value);

type DemandedPorts<Declaration> = (
  Declaration extends StoreDeclaration<string, unknown, infer Ports>
    ? (ports: Ports) => void
    : never
) extends (ports: infer All) => void
  ? All
  : never;

const declarationOf = (declaration: StoreDeclaration): Declared => {
  const found = declared.get(declaration);
  if (found === undefined) {
    throw new StoreGraphError(
      `store "${declaration.name}" was not declared with declareStore`
    );
  }
  return found;
};

/**
 * Builds every declaration in dependency order and hands each `create` its dependencies and the ports. A failing
 * build disposes what it already built.
 */
export const createStores = <
  const Declarations extends readonly StoreDeclaration[],
>(
  declarations: Declarations,
  ports: DemandedPorts<Declarations[number]>,
  options: StoresOptions = {}
): StoreRegistry => {
  const { measures } = options;
  const known = declarations.map((declaration) => ({
    declaration,
    ...declarationOf(declaration),
  }));
  const creators = new Map(
    known.map((entry) => [entry.declaration, entry.create])
  );
  const built = new Map<string, unknown>();
  const resets = new Map<string, (() => void)[]>();
  const holdersOfFamilies = new Set<ReadableStore<unknown>>();
  let releaseDevtools: Unsubscribe | null = null;
  const disposers: (() => void)[] = [
    () => {
      releaseDevtools?.();
    },
  ];
  try {
    for (const declaration of buildOrder(declarations)) {
      const create = creators.get(declaration);
      if (create === undefined) {
        continue;
      }
      const deps = Object.fromEntries(
        declaration.dependencies.map((dependency) => [
          dependency,
          built.get(dependency),
        ])
      );
      const { created, reset } = createWithScope(
        declaration,
        create,
        deps,
        ports
      );
      const dispose = createdDisposer(created);
      if (dispose !== null) {
        disposers.push(dispose);
      }
      for (const holder of familyStoresOf(created)) {
        if (!holdersOfFamilies.has(holder)) {
          holdersOfFamilies.add(holder);
          disposers.push(() => disposeFamily(holder.get()));
        }
      }
      const { scope } = declaration;
      if (scope !== undefined) {
        if (reset === undefined) {
          throw new StoreGraphError(
            `store "${declaration.name}" must call onEndScope during create`
          );
        }
        const group = resets.get(scope) ?? [];
        group.push(reset);
        resets.set(scope, group);
      }
      if (measures !== undefined) {
        attachMeasuresTo(created, measures);
      }
      const name = createdName(created);
      if (name !== null && name !== declaration.name) {
        throw new StoreGraphError(
          `store "${declaration.name}" created a store named "${name}"`
        );
      }
      built.set(declaration.name, created);
    }
  } catch (error) {
    const failures = runReversed(disposers);
    if (failures.length === 0) {
      throw error;
    }
    throw new AggregateError(
      [error, ...failures],
      `store construction failed, and ${failures.length} built stores failed to dispose`,
      { cause: error }
    );
  }
  const registry = new Registry(built, disposers, resets);
  releaseDevtools = registerDevtools(() => ({
    declaredAt: (declaration) => declared.get(declaration)?.site?.stack ?? null,
    declarations,
    kind: "stores",
    stores: registry,
  }));
  return registry;
};

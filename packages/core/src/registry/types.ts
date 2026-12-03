import type { Measures } from "@/devtools/measures";

declare const phantom: unique symbol;

/** The frozen token `declareStore` returns; `createStores` builds the real object. */
export interface StoreDeclaration<
  Name extends string = string,
  Created = unknown,
  Ports = never,
> {
  readonly kind: "store";
  readonly name: Name;
  readonly dependencies: readonly string[];
  /** Phantom, never present at runtime: what `create` returns and which ports it needs. */
  readonly [phantom]?: {
    readonly created: Created;
    readonly ports: (ports: Ports) => void;
  };
}

/** What `create` receives. Annotate `ports` here to make `createStores` demand them. */
export interface StoreContext<
  Name extends string = string,
  Dependencies extends string = string,
  Ports = unknown,
> {
  readonly name: Name;
  readonly deps: Readonly<Record<Dependencies, unknown>>;
  readonly ports: Ports;
}

export interface StoreSpec<
  Name extends string,
  Dependencies extends string,
  Ports,
  Created,
> {
  readonly name: Name;
  readonly dependencies: readonly Dependencies[];
  readonly create: (
    context: StoreContext<Name, Dependencies, Ports>
  ) => Created;
}

export interface StoreRegistry {
  readonly get: <Created>(
    declaration: StoreDeclaration<string, Created>
  ) => Created;
  /** Disposes every built store in reverse build order. */
  readonly dispose: () => void;
}

export interface StoresOptions {
  readonly measures?: Measures;
}

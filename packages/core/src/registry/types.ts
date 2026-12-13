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
  readonly scope?: string;
  readonly dependencies: readonly string[];
  /** Phantom, never present at runtime: what `create` returns and which ports it needs. */
  readonly [phantom]?: {
    readonly created: Created;
    readonly ports: (ports: Ports) => void;
  };
}

/**
 * Apps register what they hand `createStores` once, and every `declareStore` sees it:
 *
 * ```ts
 * declare module "@usespice/core" {
 *   interface Register {
 *     ports: AppPorts;
 *   }
 * }
 * ```
 */
export interface Register {}

/** The ports of a register: its `ports`, or `unknown` while nothing is registered. */
export type PortsOf<R> = R extends { readonly ports: infer Ports }
  ? Ports
  : unknown;

/** The app's ports, as registered on `Register`. */
export type RegisteredPorts = PortsOf<Register>;

/** A store `create` depends on: its name, or its declaration (which types `deps` with what it creates). */
export type Dependency = string | StoreDeclaration<string, unknown, never>;

type DependencyName<D> = D extends string
  ? D
  : D extends StoreDeclaration<infer Name, unknown, never>
    ? Name
    : never;

type DependencyValue<D> =
  D extends StoreDeclaration<string, infer Created, never> ? Created : unknown;

/** What `create` finds in `deps`: each declared dependency by name, typed when it was given as a declaration. */
export type DepsOf<Dependencies extends Dependency> = {
  readonly [D in Dependencies as DependencyName<D>]: DependencyValue<D>;
};

/** The declared name, dependencies, ports and scope registration available during `create`. */
export interface StoreContext<
  Name extends string = string,
  Deps = Readonly<Record<string, unknown>>,
  Ports = RegisteredPorts,
> {
  readonly name: Name;
  readonly deps: Deps;
  /** Scoped declarations register one reset synchronously during creation. */
  readonly onEndScope: (reset: () => void) => void;
  readonly ports: Ports;
}

export interface StoreSpec<
  Name extends string,
  Dependencies extends Dependency,
  Created,
  Ports,
> {
  readonly name: Name;
  readonly scope?: string;
  readonly dependencies: readonly Dependencies[];
  readonly create: (
    context: StoreContext<Name, DepsOf<Dependencies>, Ports>
  ) => Created;
}

export interface StoreRegistry {
  readonly get: <Created>(
    declaration: StoreDeclaration<string, Created>
  ) => Created;
  /** Resets matching stores in reverse build order in one batch, keeping subscriptions live. */
  readonly endScope: (scope: string) => void;
  /** Disposes every built store in reverse build order. */
  readonly dispose: () => void;
}

export interface StoresOptions {
  readonly measures?: Measures;
}

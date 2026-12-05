// Type-checked, never run: an app registers its ports once, and every unannotated `create` sees them. This lives
// in its own program because the augmentation is global to whatever compiles it.
import { createStore, createStores, declareStore } from "@usespice/core";
import type { RegisteredPorts, StoreContext } from "@usespice/core";

interface AppPorts {
  readonly clock: { readonly now: () => number };
}

declare module "@usespice/core" {
  interface Register {
    ports: AppPorts;
  }
}

const registered: RegisteredPorts extends AppPorts ? true : false = true;

export const clock = declareStore({
  create: ({ name, ports }) => createStore(ports.clock.now(), { name }),
  dependencies: [],
  name: "clock",
});

// A store can still say it needs other ports: they add to what createStores demands.
export const audit = declareStore({
  create: ({
    name,
    ports,
  }: StoreContext<
    "audit",
    unknown,
    { readonly log: (line: string) => void }
  >) => createStore(() => ports.log(name), { name }),
  dependencies: [],
  name: "audit",
});

const ignore = (): undefined => undefined;

export const build = () => {
  // @ts-expect-error the registered clock port is required
  createStores([clock], {});
  // @ts-expect-error audit's own log port is required too
  createStores([clock, audit], { clock: { now: () => 0 } });
  return [
    registered,
    createStores([clock, audit], { clock: { now: () => 0 }, log: ignore }),
  ] as const;
};

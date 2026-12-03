// Type flow through declarations: what `create` needs from ports is what `createStores` demands, and the registry
// hands back exactly what `create` built.
import { expect, expectTypeOf, test } from "bun:test";

import { createStores, declareStore } from "@/registry/declare";
import { createStore } from "@/store/store";
import type { Store } from "@/store/types";

interface EnginePorts {
  readonly engine: { readonly greet: (name: string) => string };
}

const greeting = declareStore({
  create: ({
    name,
    ports,
  }: {
    readonly name: "greeting";
    readonly ports: EnginePorts;
  }) => ({
    value: createStore(ports.engine.greet("orni"), { name }),
  }),
  dependencies: [],
  name: "greeting",
});

const shout = declareStore({
  create: ({ deps, name }) => {
    expectTypeOf(deps).toEqualTypeOf<Readonly<Record<"greeting", unknown>>>();
    return createStore("!", { name });
  },
  dependencies: ["greeting"],
  name: "shout",
});

test("createStores demands the ports its declarations need and returns what create built", () => {
  const stores = createStores([shout, greeting], {
    engine: { greet: (name: string) => `hello ${name}` },
  });
  const handle = stores.get(greeting);
  expectTypeOf(handle).toEqualTypeOf<{ value: Store<string> }>();
  expectTypeOf(stores.get(shout)).toEqualTypeOf<Store<string>>();
  expect(handle.value.get()).toBe("hello orni");

  const withoutEngine = () =>
    // @ts-expect-error the greeting declaration needs an engine port
    createStores([greeting], {});
  expect(withoutEngine).toThrow(TypeError);
});

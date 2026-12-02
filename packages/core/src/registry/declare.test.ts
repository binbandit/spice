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
    value: createStore(ports.engine.greet("spice"), { name }),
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
  expect(handle.value.get()).toBe("hello spice");

  const withoutEngine = () =>
    // @ts-expect-error the greeting declaration needs an engine port
    createStores([greeting], {});
  expect(withoutEngine).toThrow(TypeError);
});

test("dependencies given as declarations type deps with what they create; names stay unknown", () => {
  const loud = declareStore({
    create: ({ deps, name }) => {
      expectTypeOf(deps.greeting).toEqualTypeOf<{ value: Store<string> }>();
      expectTypeOf(deps.shout).toBeUnknown();
      return createStore(`${deps.greeting.value.get()}!`, { name });
    },
    dependencies: [greeting, "shout"],
    name: "loud",
  });
  expect(loud.dependencies).toEqual(["greeting", "shout"]);
  const stores = createStores([loud, shout, greeting], {
    engine: { greet: (name: string) => `hi ${name}` },
  });
  expect(stores.get(loud).get()).toBe("hi spice!");
});

// Registry: declareStore/createStores build order, graph errors, name check, disposal (spec 3.4, 3.5.11,
// 4.5 tests 33-34).
import { describe, expect, test } from "bun:test";

import type { StoreDeclaration } from "@/impl/types";
import { impl } from "@/support/harness";

const {
  StoreGraphError,
  createStore,
  createStores,
  declareStore,
  memberOf,
  storeFamily,
} = impl.core;

const plain = (
  name: string,
  dependencies: readonly string[],
  built: string[] = []
) =>
  declareStore({
    create: () => {
      built.push(name);
      return { value: createStore(0, { name }) };
    },
    dependencies,
    name,
  });

const graphError = (run: () => unknown): Error => {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(StoreGraphError);
    expect((error as Error).name).toBe("StoreGraphError");
    return error as Error;
  }
  throw new Error("expected a StoreGraphError");
};

describe("declarations", () => {
  test("declareStore returns a frozen token with kind, name and dependencies", () => {
    const declaration = plain("a", ["b"]);
    expect(declaration).toEqual({
      dependencies: ["b"],
      kind: "store",
      name: "a",
    });
    expect(Object.isFrozen(declaration)).toBe(true);
  });

  test("create receives its declared name, its built dependencies and the ports", () => {
    const ports = { engine: "engine" };
    const base = declareStore({
      create: ({ name }) => ({ value: createStore(1, { name }) }),
      dependencies: [],
      name: "base",
    });
    let seen: unknown;
    const top = declareStore({
      create: (context) => {
        seen = context;
        return { value: createStore(2, { name: context.name }) };
      },
      dependencies: ["base"],
      name: "top",
    });
    const stores = createStores([top, base], ports);
    expect(seen).toEqual({
      deps: { base: stores.get(base) },
      name: "top",
      ports,
    });
  });
});

describe("build order and graph errors", () => {
  test("33. stores build in dependency order, ties broken by name", () => {
    const built: string[] = [];
    createStores(
      [
        plain("c", [], built),
        plain("a", ["c"], built),
        plain("b", [], built),
        plain("d", ["a", "b"], built),
      ],
      {}
    );
    expect(built).toEqual(["b", "c", "a", "d"]);
  });

  test("33. a cycle throws StoreGraphError naming the cycle path", () => {
    const error = graphError(() =>
      createStores(
        [plain("a", ["b"]), plain("b", ["c"]), plain("c", ["a"])],
        {}
      )
    );
    expect(error.message).toBe("store dependency cycle: a → b → c → a");
  });

  test("33. two declarations with one name throw StoreGraphError", () => {
    const error = graphError(() =>
      createStores([plain("a", []), plain("a", [])], {})
    );
    expect(error.message).toBe('two stores declare the name "a"');
  });

  test("33. a missing dependency throws StoreGraphError", () => {
    const error = graphError(() => createStores([plain("a", ["ghost"])], {}));
    expect(error.message).toBe(
      'store "a" depends on "ghost", which is not declared'
    );
  });

  test("a token not made by declareStore throws StoreGraphError", () => {
    const forged: StoreDeclaration<string, unknown> = {
      dependencies: [],
      kind: "store",
      name: "forged",
    };
    const error = graphError(() => createStores([forged], {}));
    expect(error.message).toBe(
      'store "forged" was not declared with declareStore'
    );
  });

  test("get on a declaration the registry did not build throws StoreGraphError", () => {
    const stores = createStores([plain("a", [])], {});
    const error = graphError(() => stores.get(plain("b", [])));
    expect(error.message).toBe('no store is declared with the name "b"');
  });
});

describe("created-name check", () => {
  test("34. create returning a store named differently throws", () => {
    const wrong = declareStore({
      create: () => createStore(0, { name: "other" }),
      dependencies: [],
      name: "mine",
    });
    expect(graphError(() => createStores([wrong], {})).message).toBe(
      'store "mine" created a store named "other"'
    );
  });

  test("the name check looks through value and snapshots", () => {
    const viaValue = declareStore({
      create: () => ({ value: createStore(0, { name: "x" }) }),
      dependencies: [],
      name: "via-value",
    });
    expect(graphError(() => createStores([viaValue], {})).message).toBe(
      'store "via-value" created a store named "x"'
    );
  });

  test("an unnamed created store fails the check (its name is unnamed)", () => {
    const unnamed = declareStore({
      create: () => createStore(0),
      dependencies: [],
      name: "anon",
    });
    expect(graphError(() => createStores([unnamed], {})).message).toBe(
      'store "anon" created a store named "unnamed"'
    );
  });

  test("a created object with no store inside passes the check", () => {
    const commands = declareStore({
      create: () => ({ ping: () => "pong" }),
      dependencies: [],
      name: "commands",
    });
    expect(createStores([commands], {}).get(commands).ping()).toBe("pong");
  });
});

const disposing = (
  name: string,
  dependencies: readonly string[],
  log: string[],
  error?: Error
) =>
  declareStore({
    create: () =>
      createStore(0, {
        name,
        onDispose: () => {
          log.push(name);
          if (error !== undefined) {
            throw error;
          }
        },
      }),
    dependencies,
    name,
  });

describe("disposal", () => {
  test("34. dispose runs in reverse build order", () => {
    const log: string[] = [];
    const stores = createStores(
      [
        disposing("b", ["a"], log),
        disposing("a", [], log),
        disposing("c", ["b"], log),
      ],
      {}
    );
    stores.dispose();
    expect(log).toEqual(["c", "b", "a"]);
  });

  test("34. dispose finishes every store, rethrows one error as is and aggregates several", () => {
    const log: string[] = [];
    const only = new Error("only");
    const single = createStores(
      [disposing("a", [], log, only), disposing("b", [], log)],
      {}
    );
    expect(() => single.dispose()).toThrow(only);
    expect(log).toEqual(["b", "a"]);

    const first = new Error("first");
    const second = new Error("second");
    const several = createStores(
      [disposing("a", [], [], first), disposing("b", [], [], second)],
      {}
    );
    try {
      several.dispose();
      throw new Error("expected an AggregateError");
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);
      expect((error as AggregateError).message).toBe(
        "2 stores failed to dispose"
      );
      expect((error as AggregateError).errors).toEqual([second, first]);
    }
  });

  test("a failing create disposes the stores already built and rethrows", () => {
    const log: string[] = [];
    const boom = new Error("create failed");
    const failing = declareStore({
      create: () => {
        throw boom;
      },
      dependencies: ["a"],
      name: "z",
    });
    expect(() => createStores([disposing("a", [], log), failing], {})).toThrow(
      boom
    );
    expect(log).toEqual(["a"]);
  });

  test("dispose disposes the members of families held by created stores", () => {
    const log: string[] = [];
    const family = declareStore({
      create: ({ name }) =>
        createStore(
          storeFamily<string, ReturnType<typeof createStore<number>>>({
            create: ({ text }) =>
              createStore(0, {
                name: `${name}:${text}`,
                onDispose: () => log.push(text),
              }),
          }),
          { name }
        ),
      dependencies: [],
      name: "fam",
    });
    const stores = createStores([family], {});
    memberOf(stores.get(family), "x");
    memberOf(stores.get(family), "y");
    stores.dispose();
    expect(log).toEqual(["y", "x"]);
  });
});

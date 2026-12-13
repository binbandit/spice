// Registry: declareStore/createStores build order, graph errors, name check, disposal.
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

const scoped = (
  name: string,
  reset: () => void,
  dependencies: readonly string[] = []
) =>
  declareStore({
    create: ({ onEndScope }) => onEndScope(reset),
    dependencies,
    name,
    scope: "session",
  });

describe("scope registration", () => {
  test("a declaration preserves its scope and rejects empty names", () => {
    expect(scoped("profile", () => {}).scope).toBe("session");
    for (const scope of ["", "  "]) {
      expect(() =>
        declareStore({
          create: () => ({}),
          dependencies: [],
          name: "bad",
          scope,
        })
      ).toThrow(StoreGraphError);
    }
  });

  test("an unscoped store cannot register a reset", () => {
    const invalid = declareStore({
      create: ({ onEndScope }) => onEndScope(() => {}),
      dependencies: [],
      name: "plain",
    });
    expect(() => createStores([invalid], {})).toThrow(StoreGraphError);
  });

  test("a scoped store must register exactly once during create", () => {
    const duplicate = declareStore({
      create: ({ onEndScope }) => {
        onEndScope(() => {});
        onEndScope(() => {});
      },
      dependencies: [],
      name: "duplicate",
      scope: "session",
    });
    expect(() => createStores([duplicate], {})).toThrow(StoreGraphError);

    const late = declareStore({
      create: ({ onEndScope }) => {
        onEndScope(() => {});
        return { register: () => onEndScope(() => {}) };
      },
      dependencies: [],
      name: "late",
      scope: "session",
    });
    const stores = createStores([late], {});
    expect(stores.get(late).register).toThrow(StoreGraphError);
  });

  test("a missing registration rolls back the returned store and its dependencies", () => {
    const disposed: string[] = [];
    const missing = declareStore({
      create: ({ name }) =>
        createStore(0, { name, onDispose: () => disposed.push(name) }),
      dependencies: ["base"],
      name: "missing",
      scope: "session",
    });
    expect(() =>
      createStores([missing, disposing("base", [], disposed)], {})
    ).toThrow(StoreGraphError);
    expect(disposed).toEqual(["missing", "base"]);
  });
});

describe("endScope", () => {
  test("resets just the named scope, dependants first, in one batch with subscriptions intact", () => {
    const resets: string[] = [];
    const counter = (
      name: string,
      scope: string,
      dependencies: readonly string[] = []
    ) =>
      declareStore({
        create: ({ onEndScope }) => {
          const value = createStore(1, { name });
          onEndScope(() => {
            resets.push(name);
            value.set(0);
          });
          return value;
        },
        dependencies,
        name,
        scope,
      });
    const base = counter("user", "session");
    const detail = counter("draft", "session", ["user"]);
    const settings = counter("theme", "device");
    const stores = createStores([detail, settings, base], {});
    const user = stores.get(base);
    const draft = stores.get(detail);
    const sum = impl.core.createDerivedStore({
      name: "sum",
      read: (get) => get(user) + get(draft),
    });
    const seen: number[] = [];
    sum.subscribe(() => seen.push(sum.get()));
    stores.endScope("session");
    expect(resets).toEqual(["draft", "user"]);
    expect(seen).toEqual([0]);
    expect(stores.get(settings).get()).toBe(1);
    stores.endScope("device");
    expect(stores.get(settings).get()).toBe(0);
    expect(stores.get(detail)).toBe(draft);
    draft.set(5);
    stores.endScope("session");
    expect(seen).toEqual([0, 5, 0]);
    expect(resets).toEqual(["draft", "user", "theme", "draft", "user"]);
  });

  test("disposing during a reset stops the walk and all future resets", () => {
    const log: string[] = [];
    const base = scoped("base", () => log.push("base"));
    const top = scoped(
      "top",
      () => {
        log.push("top");
        stores.dispose();
      },
      ["base"]
    );
    const stores = createStores([base, top], {});
    stores.endScope("session");
    stores.endScope("session");
    expect(log).toEqual(["top"]);
  });

  test("a throwing reset leaves the remaining resets live and rethrows the original error", () => {
    const log: string[] = [];
    const failure = new Error("reset");
    const base = scoped("base", () => log.push("base"));
    const top = scoped(
      "top",
      () => {
        throw failure;
      },
      ["base"]
    );
    const stores = createStores([base, top], {});
    expect(() => stores.endScope("session")).toThrow(failure);
    expect(log).toEqual(["base"]);
  });

  test("aggregates reset errors in order followed by the batch flush error", () => {
    const first = new Error("first");
    const second = new Error("second");
    const flush = new Error("flush");
    const base = declareStore({
      create: ({ onEndScope, name }) => {
        const value = createStore(1, { name });
        onEndScope(() => {
          value.set(0);
          throw second;
        });
        return value;
      },
      dependencies: [],
      name: "base",
      scope: "session",
    });
    const top = scoped(
      "top",
      () => {
        throw first;
      },
      ["base"]
    );
    const stores = createStores([top, base], {});
    stores.get(base).subscribe(() => {
      throw flush;
    });
    try {
      stores.endScope("session");
      throw new Error("expected an AggregateError");
    } catch (error) {
      if (!(error instanceof AggregateError)) {
        throw error;
      }
      expect(error.message).toBe("3 stores failed to end the scope");
      expect(error.errors).toEqual([first, second, flush]);
    }
  });
});

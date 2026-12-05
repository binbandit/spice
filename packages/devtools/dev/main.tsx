// A small app with every kind of target: a registry, plain, derived and resource stores, a family, a real rpc edge
// (served and bridged in this one window) and a real navigation runtime, so each panel page has something to show.
import "@usespice/devtools/install";
import {
  createDerivedStore,
  createResourceStore,
  createStore,
  createStores,
  declareStore,
  memberOf,
  storeFamily,
} from "@usespice/core";
import type { Store, StoreFamily } from "@usespice/core";
import {
  broadcastChannel,
  connectBridge,
  startCollector,
} from "@usespice/devtools";
import { mountDevtoolsOverlay } from "@usespice/devtools/panel";
import {
  buildCatalogFromModules,
  createNavigationRuntime,
  defineEntrypoint,
  Spice,
} from "@usespice/navigation";
import type { Link, SpiceApp } from "@usespice/navigation";
import { StoresProvider, useStoreHandle, useStoreValue } from "@usespice/react";
import {
  bridgeEdge,
  declareRpcEdge,
  rpcMethod,
  rpcNumber,
  rpcObject,
  rpcString,
  serveEdge,
} from "@usespice/rpc";
import { createMemoryTransport } from "@usespice/transport-memory";
import { createRoot } from "react-dom/client";

interface Todo {
  readonly id: number;
  readonly title: string;
  readonly done: boolean;
  readonly tags: ReadonlySet<string>;
  readonly createdAt: Date;
}

const settings = declareStore({
  create: () =>
    createStore({ density: "compact", theme: "system" }, { name: "settings" }),
  dependencies: [],
  name: "settings",
});

const todos = declareStore({
  create: () =>
    createStore<readonly Todo[]>(
      [
        {
          createdAt: new Date("2026-11-30T09:00:00Z"),
          done: true,
          id: 1,
          tags: new Set(["setup"]),
          title: "Sketch the store graph",
        },
        {
          createdAt: new Date("2026-12-01T14:30:00Z"),
          done: false,
          id: 2,
          tags: new Set(["ui", "panel"]),
          title: "Build the devtools panel",
        },
        {
          createdAt: new Date("2026-12-02T11:15:00Z"),
          done: false,
          id: 3,
          tags: new Set(["agents"]),
          title: "Bridge for coding agents",
        },
      ],
      { name: "todos" }
    ),
  dependencies: [],
  name: "todos",
});

const filter = declareStore({
  create: () => createStore<"all" | "open" | "done">("all", { name: "filter" }),
  dependencies: [],
  name: "filter",
});

const visible = declareStore({
  create: ({ deps }) => {
    const all = deps.todos as Store<readonly Todo[]>;
    const by = deps.filter as Store<"all" | "open" | "done">;
    return createDerivedStore({
      name: "visibleTodos",
      read: (get) => {
        const mode = get(by);
        return get(all).filter(
          (todo) => mode === "all" || (mode === "done") === todo.done
        );
      },
    });
  },
  dependencies: ["todos", "filter"],
  name: "visibleTodos",
});

const stats = declareStore({
  create: ({ deps }) => {
    const all = deps.todos as Store<readonly Todo[]>;
    return createDerivedStore({
      name: "todoStats",
      read: (get) => {
        const list = get(all);
        return {
          done: list.filter((todo) => todo.done).length,
          total: list.length,
        };
      },
    });
  },
  dependencies: ["todos"],
  name: "todoStats",
});

const profile = declareStore({
  create: () =>
    createResourceStore({
      name: "profile",
      read: async () => {
        // A slow network, so the resource shows `loading` first.
        const { promise, resolve } = Promise.withResolvers<undefined>();
        setTimeout(resolve, 400);
        await promise;
        return {
          handle: "ada",
          name: "Ada Lovelace",
          roles: ["owner", "reviewer"],
        };
      },
    }),
  dependencies: [],
  name: "profile",
});

type Drafts = StoreFamily<number, Store<string>>;

const drafts = declareStore({
  create: () =>
    createStore<Drafts>(
      storeFamily({
        create: ({ text }) => createStore("", { name: `drafts:${text}` }),
      }),
      { name: "drafts" }
    ),
  dependencies: [],
  name: "drafts",
});

const registry = createStores(
  [settings, todos, filter, visible, stats, profile, drafts],
  {}
);

// Bring a couple of family members to life, and a second "toast" instance to show `name#2` grouping.
const draftStore = registry.get(drafts);
memberOf(draftStore, 2).set("Pages: stores, graph, values");
memberOf(draftStore, 3).set("NDJSON over a unix socket");
createStore({ message: "Saved" }, { name: "toast" });
createStore({ message: "Copied" }, { name: "toast" });

// A real navigation runtime and a real rpc edge, which register themselves with the hook. The views give the
// Renders page something to time: the todos view is deliberately slow, and the todo and settings views load
// behind fallbacks ("reload todo" re-runs its loader, sometimes past its budget).
const pause = (ms: number) => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, ms);
  return promise;
};

const todosScreen = defineEntrypoint();
const todoScreen = defineEntrypoint({
  loader: async (link: { readonly params: { readonly id: number } }) => {
    await pause(200 + Math.random() * 300);
    return link.params.id;
  },
  params: rpcObject({ id: rpcNumber() }),
});
const settingsScreen = defineEntrypoint();

const busyFor = (ms: number) => {
  const until = performance.now() + ms;
  while (performance.now() < until) {
    // Spins on purpose: a view over its render budget.
  }
};

const TodosView = () => {
  busyFor(6);
  return <p>All todos (a view that takes about 6ms to render).</p>;
};
const TodoView = ({ preloaded }: { readonly preloaded: number }) => (
  <p>Todo {preloaded}</p>
);
const SettingsView = () => <p>Settings</p>;
const Loading = () => <p className="loading">Loading…</p>;

// A view's chunk arrives after `delayMs`, so its first open shows the loading fallback.
const viewOf =
  (component: unknown, delayMs = 0) =>
  async () => {
    await pause(delayMs);
    return { default: component };
  };
const catalog = buildCatalogFromModules([
  {
    module: { default: todosScreen },
    path: "/features/todos/workspace/entrypoint.ts",
  },
  { module: viewOf(TodosView), path: "/features/todos/workspace/view.tsx" },
  {
    module: { default: todoScreen },
    path: "/features/todo/workspace/entrypoint.ts",
  },
  {
    module: viewOf(TodoView, 400),
    path: "/features/todo/workspace/view.tsx",
  },
  {
    module: { default: Loading },
    path: "/features/todo/workspace/loading.tsx",
  },
  {
    module: { default: settingsScreen },
    path: "/features/settings/overlay/entrypoint.ts",
  },
  {
    module: viewOf(SettingsView, 120),
    path: "/features/settings/overlay/view.tsx",
  },
  {
    module: { default: Loading },
    path: "/features/settings/overlay/loading.tsx",
  },
]);
const navigation = createNavigationRuntime(
  catalog,
  {
    facts: createStore({}, { name: "facts" }),
    name: "playground",
    onEntrypointError: (error) => console.error(error),
  },
  {
    budgets: {
      "overlay:settings": 8,
      "workspace:todo": 300,
      "workspace:todos": 4,
    },
  }
);
void navigation.actions.open(todosScreen.link());

const sync = declareRpcEdge("todos.sync", {
  methods: {
    list: rpcMethod<readonly string[]>().noArgs,
    save: rpcMethod<null>().args({ title: rpcString() }),
  },
});
const transport = createMemoryTransport<null>();
serveEdge(sync, {
  handlers: {
    list: { run: () => ["Sketch the store graph"], trust: "open" },
    save: { run: () => null, trust: "open" },
  },
  transport: transport.server,
  trust: { open: { kind: "open", why: "the playground has one window" } },
});
bridgeEdge(sync, transport.connect(null));

// The page's theme lives on <html data-theme>, the way the starter keeps it, and the overlay follows it.
const setPageTheme = (theme: string | null) => {
  const html = document.documentElement;
  if (theme === "light" || theme === "dark") {
    html.dataset.theme = theme;
    html.style.colorScheme = theme;
  } else {
    delete html.dataset.theme;
    html.style.colorScheme = "light dark";
  }
};
setPageTheme(new URLSearchParams(location.search).get("theme"));

const flipPageTheme = () => {
  const current =
    document.documentElement.dataset.theme ??
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  setPageTheme(current === "dark" ? "light" : "dark");
};

const TodoList = () => {
  const list = useStoreValue(visible);
  const counts = useStoreValue(stats);
  const mode = useStoreValue(filter);
  const setMode = useStoreHandle(filter);
  const allTodos = useStoreHandle(todos);
  return (
    <>
      <h1 style={{ fontSize: 20 }}>Playground</h1>
      <p>
        {counts.done} of {counts.total} done. Open devtools with the pill at the
        bottom right, or Alt+Shift+D.
      </p>
      <div style={{ display: "flex", gap: 8 }}>
        {(["all", "open", "done"] as const).map((next) => (
          <button
            disabled={next === mode}
            key={next}
            onClick={() => setMode.set(next)}
            type="button"
          >
            {next}
          </button>
        ))}
        <button
          onClick={() =>
            allTodos.update((previous) => [
              ...previous,
              {
                createdAt: new Date(),
                done: false,
                id: previous.length + 1,
                tags: new Set(),
                title: `Todo ${previous.length + 1}`,
              },
            ])
          }
          type="button"
        >
          add
        </button>
        <button onClick={flipPageTheme} type="button">
          theme
        </button>
      </div>
      <ul>
        {list.map((todo) => (
          <li key={todo.id}>
            <label>
              <input
                checked={todo.done}
                onChange={() =>
                  allTodos.update((previous) =>
                    previous.map((item) =>
                      item.id === todo.id ? { ...item, done: !item.done } : item
                    )
                  )
                }
                type="checkbox"
              />{" "}
              {todo.title}
            </label>
          </li>
        ))}
      </ul>
    </>
  );
};

const app: SpiceApp = { catalog, runtime: navigation, stores: registry };

const openScreen = (link: Link) => {
  void navigation.actions.open(link);
};

// Re-runs the todo loaders: a committed todo view suspends on the new run and shows its loading fallback.
const reloadTodos = () => {
  for (const id of [1, 2, 3]) {
    navigation.actions.invalidate(todoScreen.link({ id }));
  }
};

const Screens = () => (
  <section style={{ borderTop: "1px solid #8884", marginTop: 24 }}>
    <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
      <button onClick={() => openScreen(todosScreen.link())} type="button">
        all todos
      </button>
      {[1, 2, 3].map((id) => (
        <button
          key={id}
          onClick={() => openScreen(todoScreen.link({ id }))}
          type="button"
        >
          todo {id}
        </button>
      ))}
      <button onClick={() => openScreen(settingsScreen.link())} type="button">
        settings
      </button>
      <button onClick={() => navigation.actions.back()} type="button">
        back
      </button>
      <button onClick={reloadTodos} type="button">
        reload todo
      </button>
    </div>
    <Spice.Workspace />
    <Spice.Overlay />
  </section>
);

const root = document.querySelector("#app");
if (root !== null) {
  createRoot(root).render(
    <Spice.Root app={app}>
      <StoresProvider stores={registry}>
        <main
          style={{ font: "14px system-ui", margin: "40px auto", maxWidth: 560 }}
        >
          <TodoList />
          <Screens />
        </main>
      </StoresProvider>
    </Spice.Root>
  );
}

const params = new URLSearchParams(location.search);
mountDevtoolsOverlay({ label: "playground", open: params.has("open") });
startCollector({ channel: broadcastChannel("process"), label: "playground" });
connectBridge({ label: "playground" });
void registry.get(profile).load();

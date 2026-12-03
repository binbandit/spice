// A small app with every kind of target: a registry, plain, derived and resource stores, a family, an rpc edge
// and a navigation app, so each panel page has something real to show.
import "@orni/devtools/install";
import {
  createDerivedStore,
  createResourceStore,
  createStore,
  createStores,
  declareStore,
  memberOf,
  storeFamily,
} from "@orni/core";
import type { Store, StoreFamily } from "@orni/core";
import {
  broadcastChannel,
  connectBridge,
  startCollector,
} from "@orni/devtools";
import { mountDevtoolsOverlay } from "@orni/devtools/panel";
import { StoresProvider, useStoreHandle, useStoreValue } from "@orni/react";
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

// A navigation app and an rpc edge, registered by shape the way @orni/navigation and @orni/rpc would.
const route = createStore("/todos", { name: "navigation" });
const hook: unknown = Reflect.get(globalThis, "__ORNI_DEVTOOLS_HOOK__");
if (
  typeof hook === "object" &&
  hook !== null &&
  "register" in hook &&
  typeof hook.register === "function"
) {
  hook.register({
    currentLocation: () => ({ params: {}, path: route.get(), slot: "main" }),
    entrypoints: () => [
      { id: "todos", surface: "main" },
      { id: "todos/detail", surface: "main" },
      { id: "settings", surface: "sheet" },
    ],
    kind: "app",
    name: "playground",
    openLocation: (location: string) => {
      if (!location.startsWith("/")) {
        throw new Error("locations start with /");
      }
      route.set(location, { commit: "transition" });
    },
    watchLocation: (listener: () => void) => route.holdCommits(listener),
  });
  hook.register({
    kind: "rpc-edge",
    methods: ["list", "save"],
    name: "todos.sync",
    role: "client",
  });
}

const TodoList = () => {
  const list = useStoreValue(visible);
  const counts = useStoreValue(stats);
  const mode = useStoreValue(filter);
  const setMode = useStoreHandle(filter);
  const allTodos = useStoreHandle(todos);
  return (
    <main
      style={{ font: "14px system-ui", margin: "40px auto", maxWidth: 560 }}
    >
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
    </main>
  );
};

const root = document.querySelector("#app");
if (root !== null) {
  createRoot(root).render(
    <StoresProvider stores={registry}>
      <TodoList />
    </StoresProvider>
  );
}

const params = new URLSearchParams(location.search);
const theme = params.get("theme");
// The playground page follows the forced theme too, so the overlay is judged on a matching page.
document.documentElement.style.colorScheme =
  theme === "dark" || theme === "light" ? theme : "light dark";
mountDevtoolsOverlay({
  label: "playground",
  open: params.has("open"),
  theme: theme === "dark" || theme === "light" ? theme : "system",
});
startCollector({ channel: broadcastChannel("process"), label: "playground" });
connectBridge({ label: "playground" });
void registry.get(profile).load();

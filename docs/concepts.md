# Concepts

Spice keeps app state in stores that live outside React. This page is the model; the API tables are in each package's README.

- [Stores and commits](#stores-and-commits)
- [Observation and demand](#observation-and-demand)
- [Derived stores](#derived-stores)
- [Resources](#resources)
- [Families](#families)
- [The registry: `declareStore`, `createStores` and ports](#the-registry)

## Stores and commits

A store is a value plus an integer version.

```ts
import { batch, createStore } from "@usespice/core";

const count = createStore(0, { name: "count" });

count.set(1); // default commit: listeners run now
count.update((n) => n + 1, { commit: "transition" }); // published once, a microtask later
count.get(); // 2: reads are always current, even before the publish
count.version(); // 2
```

Every write is one of two **commits**:

| Commit | Published | In React |
| --- | --- | --- |
| `default` | Synchronously, or once at the end of the enclosing `batch()`. | Renders urgently. |
| `transition` | Once per store per microtask, however many writes happened. | Delivered inside `startTransition`: React may keep the current UI and interrupt the render. |

Rules that follow from the model:

- Setting an equal value (`Object.is`) does nothing: no version bump, no publish.
- A default write in the same tick as a pending transition upgrades that publish to one `default` publish.
- `batch(() => { a.set(1); b.set(2) })` publishes each store once, after the callback.
- Use `default` for direct responses to input (typing, toggles, "loading" indicators). Use `transition` for data arriving from elsewhere and anything that may suspend.

## Observation and demand

Stores load because something is looking at them, not because they exist.

- `subscribe`, `subscribeCommits` and `observeWork` count as **observers**. The first observer runs the store's `onObserved`; the cleanup it returns runs one microtask after the last observer leaves. A new observer in that microtask cancels the cleanup, so remounts and React StrictMode do not restart work.
- `holdCommits` listens **without** creating demand. The React binding uses it to stay subscribed while a view is hidden.

```ts
import { createStore } from "@usespice/core";

const clock = createStore(Date.now(), {
  name: "clock",
  onObserved: () => {
    const timer = setInterval(() => clock.set(Date.now()), 1000);
    return () => clearInterval(timer);
  },
});
```

In React, a mounted component that reads a store observes it, from its passive effect. A component inside `<Activity mode="hidden">` stops observing but keeps receiving commits, and catches up by version when it is shown again. So screens that are kept alive stop polling and watching, for free.

## Derived stores

A derived store computes a value from other stores through a tracking `get`.

```ts
import { createDerivedStore, createStore } from "@usespice/core";

const items = createStore<readonly { done: boolean }[]>([], {
  name: "todo.items",
});
const filter = createStore<"all" | "open">("all", { name: "todo.filter" });

const visible = createDerivedStore({
  name: "todo.visible",
  read: (get) => {
    const all = get(items);
    return get(filter) === "all" ? all : all.filter((item) => !item.done);
  },
});
```

- Dependencies are re-collected on every computation, so branches that stop reading a store stop reacting to it.
- With listeners it recomputes eagerly and publishes once per flush, glitch-free through diamonds. Its commit is a `transition` only when every commit that caused it was one.
- Without listeners `get()` recomputes only when a dependency's version moved.
- Observing a derived store observes its dependencies, so demand reaches the sources.
- `read` must be pure. Writing a store it read throws `DerivedWriteError`.

Use `equals: contentEquals` when a derived store builds arrays or plain objects. It compares arrays by length and index, so a hole equals an explicit `undefined` in either direction. Leaves follow `Object.is`, including `NaN` and signed zero.

## Resources

A resource store loads an async value and exposes it as a snapshot:

```ts
import type { Failure } from "@usespice/core";

type ResourceSnapshot<T> =
  | { status: "loading"; previous?: T }
  | { status: "ready"; value: T }
  | { status: "failed"; failure: Failure; previous?: T }
  | { status: "empty" }
  | { status: "unavailable"; reason: string };
```

```ts
import { ClassifiedFailure, createResourceStore } from "@usespice/core";

const profile = createResourceStore({
  name: "profile",
  read: async (signal) => {
    const response = await fetch("/api/profile", { signal });
    if (response.status === 401) {
      throw new ClassifiedFailure({ code: "signed-out" });
    }
    return response.json() as Promise<{ name: string }>;
  },
  unavailableCodes: ["signed-out"],
  freshMs: 60_000,
});
```

- **Single flight.** Concurrent `load()` calls share one read. `refresh()` supersedes: it aborts the running read's `signal` and ignores its late result.
- **Failures are classified.** Only a `ClassifiedFailure` becomes a `failed` (or, for a code in `unavailableCodes`, `unavailable`) snapshot. Any other error is a bug and rejects, so it is not silently rendered as UI state.
- `read` resolving `null` or `undefined` gives `empty`.
- `load()` reads once. With `freshMs`, a later `load()` revalidates quietly when the value is stale. `refresh()` normally shows `loading` with `previous`. Use `refresh({ quiet: true })` to keep the current snapshot for one refresh. Configure `quietRevalidation.isSameValue` to refresh installed values quietly by default and renew freshness on equal results without publishing.
- `write(fn)` installs the result of a mutation (re-reading and rethrowing on failure); `settleWrite(fn)` turns classified failures into a `failed` snapshot; `ingest(value)` installs a value pushed by the backend.
- Settled snapshots and `ingest` commit as transitions by default (`commit: { settle, ingest }` changes that). The `loading` snapshot of a loud read is always a default commit.

### Handling notifications during a read

Call `invalidate()` when a change notification means the current request might miss an update. If three notifications arrive during one read, that read still settles and publishes its result or classified failure. One quiet read then checks for newer data. The first `load()` or `refresh()` promise only waits for the first read.

The follow-up belongs to that read. Superseding it with a refresh, expiration, push, reset or write cancels the follow-up, as does disposing the resource. A settle listener that starts new work takes precedence. An unclassified exception rejects the original promise without triggering a retry.

With no read running, `invalidate()` behaves like `heal()`. It re-reads an installed value or a failed or empty resource. It leaves an untouched resource idle.

In React, `useStoreValue(resource)` suspends on the first load (and starts it), then returns the settled snapshot. Later reloads keep showing the last settled snapshot instead of suspending again. Components branch on `status`; failures do not throw.

## Families

A family is a keyed collection of member stores, held as the value of a parent store.

```ts
import {
  createResourceStore,
  createStore,
  memberOf,
  storeFamily,
} from "@usespice/core";
import type { MemberContext } from "@usespice/core";

const notes = createStore(
  storeFamily({
    create: ({ key }: MemberContext<string>) =>
      createResourceStore({
        name: `notes.items:${key}`,
        read: () => fetch(`/api/notes/${key}`).then((r) => r.json()),
      }),
    // Collect a member 30 s after nothing holds it.
    keep: (_member, collect) => {
      const timer = setTimeout(collect, 30_000);
      return () => clearTimeout(timer);
    },
  }),
  { name: "notes.items" }
);

const first = memberOf(notes, "n1"); // created on first use; the parent republishes
notes.get().peek("n1"); // the same member
```

- The parent's value is an immutable membership snapshot (`size`, `has`, `peek`, `keys`). Each membership change publishes a new one.
- `keep(context, collect)` is asked whenever a member becomes unheld (and right after it is created); it returns a cancel, which runs once: when the member is held again, collected or disposed. **Without `keep`, members live until the family is disposed.**
- A collected member freezes: `get()` keeps returning its last value and writes do nothing.
- `onObserved({ key, member })` on the family runs per member, like a store's `onObserved`: the place to start and stop a per-key watch.
- Name members `${family}:${key}` so devtools group them.
- Keys that are not strings or numbers need `key: (k) => string`.

In React, `useMemberValue(parent, key)` creates the member during render (as a transition) and reads it. For a resource member, `useMemberSnapshot(parent, key)` exposes the full snapshot, including `loading`, without suspending.

## The registry

Apps declare stores with `declareStore` and build them all at once with `createStores`. Declarations are frozen tokens; the objects are created in dependency order.

```ts
import { createStore, createStores, declareStore } from "@usespice/core";

// Registered once per app: every `create` receives these as `ports`.
interface AppPorts {
  readonly storage: Pick<Storage, "getItem" | "setItem">;
}

declare module "@usespice/core" {
  interface Register {
    ports: AppPorts;
  }
}

export const settings = declareStore({
  name: "settings",
  dependencies: [],
  create: ({ name, ports }) => {
    const value = createStore(ports.storage.getItem("theme") ?? "system", {
      name,
    });
    return {
      value,
      setTheme: (theme: string) => {
        value.set(theme);
        ports.storage.setItem("theme", theme);
      },
    };
  },
});

// `createStores` demands the registered ports.
const stores = createStores([settings], { storage: localStorage });
stores.get(settings).setTheme("dark");
```

- **Handles.** `create` returns a handle: by convention `value` is the store components read, next to commands (plain functions) and members (families). `useStoreValue(declaration)` reads `value`; `useStoreHandle(declaration)` returns the whole handle.
- **Ports** are the capability bag every `create` receives: edge clients, storage, the clock. Register their type once on `Register` (module augmentation, as above) and every `create` sees them typed, while `createStores` demands them, so a missing port is a type error. A store that needs extra ports annotates its context (`create: (context: StoreContext<"audit", unknown, AuditPorts>) => ...`); `createStores` then demands the registered ports and those.
- **Dependencies** are other declarations (or their names); they are built first and passed to `create` as `deps`, keyed by name. A dependency given as its declaration (`dependencies: [profile]`) types `deps.profile` with what `profile` creates; a name stays `unknown`. `StoreGraphError` reports duplicates, missing dependencies and cycles with the path.
- The name passed to `create` must be the name of the store it creates. Names are unique per registry and stable: devtools and member names use them.
- `stores.dispose()` disposes in reverse build order.
- `createStores(declarations, ports, { measures })` attaches a timing sink. The registry checks `measures.active` on each publish. When it is `false`, core skips both `now()` and `record()`. Timing is enabled by default for an attached sink.

### Ending a scope

Use a shared scope for stores that need to reset together, such as the current account's drafts and selection. Each store decides how to clear its data.

```ts
import { createStore, createStores, declareStore } from "@usespice/core";

import { createPorts } from "@/app/ports";

const draft = declareStore({
  name: "draft",
  scope: "account",
  dependencies: [],
  create: ({ name, onEndScope }) => {
    const text = createStore("", { name });
    onEndScope(() => text.set(""));
    return text;
  },
});

const stores = createStores([draft], createPorts());
stores.get(draft).set("Unsent text");
stores.endScope("account");
stores.get(draft).get(); // ""
```

The scope name must be a non-empty string. A scoped store must call `onEndScope(reset)` exactly once before `create` returns. Calling it late, twice or without a scope throws `StoreGraphError`. A missing registration fails construction and rolls back the stores already built.

`endScope` resets dependants before their dependencies in one batch. Other scopes keep their data. The same stores and subscriptions remain live across repeated calls. The registry collects reset and flush errors, rethrowing a single error or combining several in an `AggregateError`. Disposal stops remaining resets and makes later calls a no-op.

# @usespice/core

Versioned observable stores with demand-driven loading, for apps that keep their state outside React. No React, no DOM.

- A **store** is a value plus an integer version. Writes are `default` commits (published synchronously, or once at the end of a `batch`) or `transition` commits (coalesced to one publish per store per microtask).
- **Demand** is explicit: `subscribe`, `subscribeCommits` and `observeWork` count as observers and start `onObserved`; its cleanup runs one microtask after the last observer leaves. `holdCommits` listens without creating demand.
- **Derived stores** track their dependencies per computation and publish once per flush, as a transition only when every commit that caused it was one.
- **Resource stores** load async values with single-flight reads, supersession, freshness and classified failures, and hand Suspense a thenable.
- **Families** are keyed collections of member stores held by a parent store; `keep` decides when an unheld member is collected.
- **Registries** build `declareStore` declarations in dependency order and type the ports each one needs.

## API

| Export | What it does |
| --- | --- |
| `createStore(initial, { name?, onObserved?, onDispose? })` | A writable store; `onDispose` adds `dispose()`. |
| `batch(run)` | Defers default publishes made in `run` to its end. |
| `createDerivedStore({ name, read, equals? })` | A store computed from others through `read(get)`; writing a store it read throws `DerivedWriteError`. |
| `createResourceStore({ read, freshMs?, quietRevalidation?, unavailableCodes?, failurePolicy?, readObserver?, clock?, commit? })` | `snapshots`, `promise`, `onSettle`, `load`, `refresh`, `invalidate`, `heal`, `expire`, `write`, `settleWrite`, `ingest`, `reset`, `dispose`. Only `ClassifiedFailure` becomes a `failed`/`unavailable` snapshot. |
| `valueOf(snapshot)` | The value a resource snapshot carries, or `null`. |
| `storeFamily({ create, key?, keep?, onObserved? })` | The initial value of a store holding a family. |
| `memberOf(parent, key, { seed?, commit? })` | The member for `key`, created on first use. |
| `familyText(family, key)`, `ensureMember(parent, key)` | Key text; create-if-current for bindings that create members during render. |
| `contentEquals(a, b)` | Compares arrays by index (holes read as `undefined`), plain objects by content, Map values by content, and Map keys and Set members by identity. Leaves use `Object.is`. Cycles, shared objects and any depth of nesting are fine. |
| `declareStore({ name, scope?, dependencies, create })`, `createStores(declarations, ports, { measures? })` | Builds the store graph. `StoreGraphError` identifies duplicate names, missing dependencies, cycles and invalid scope registrations. |
| `Register`, `RegisteredPorts`, `StoreContext`, `DepsOf` | App-wide ports by module augmentation; what `create` receives. |
| `realClock`, `Clock` | The time seam resources use. |
| `DevtoolsHook`, `Measures` | `globalThis.__SPICE_DEVTOOLS_HOOK__` registration and the timing sink. Set `measures.active` to `false` to skip clock reads and recording for store publishes. Omit it to enable timing. |

### Refreshing resources

- `refresh({ quiet: true })` supersedes the running read and keeps the current snapshot until the new read settles. By default, `refresh()` shows `loading` with the previous value. Configuring `quietRevalidation` also suppresses that loading state and lets equal results renew freshness without publishing.
- `invalidate()` lets the current read finish. All invalidations during that read request one quiet follow-up after a result or classified failure. The original promise settles independently. Superseding the read, disposing the resource or throwing an unclassified error cancels the follow-up.
- With no read in flight, `invalidate()` calls `heal()`. It re-reads installed values and failed or empty resources. A resource that has never loaded stays idle.

## Example

```ts
import {
  ClassifiedFailure,
  createResourceStore,
  createStore,
  createStores,
  declareStore,
} from "@usespice/core";

// Once per app: the ports every `create` receives.
declare module "@usespice/core" {
  interface Register {
    ports: {
      readonly engine: {
        readonly profile: (
          signal: AbortSignal
        ) => Promise<{ name: string } | null>;
      };
    };
  }
}

export const profile = declareStore({
  name: "profile",
  scope: "session",
  dependencies: [],
  create: ({ name, onEndScope, ports }) => {
    const resource = createResourceStore({
      name,
      read: (signal) => ports.engine.profile(signal),
      unavailableCodes: ["signed-out"],
    });
    const editing = createStore(false, { name: `${name}.editing` });
    onEndScope(() => {
      resource.reset();
      editing.set(false);
    });
    return { resource, editing };
  },
});

// A dependency given as its declaration types `deps`: `deps.profile` is what `profile` created.
export const greeting = declareStore({
  name: "greeting",
  dependencies: [profile],
  create: ({ deps, name }) =>
    createStore(deps.profile.editing.get() ? "Editing" : "Hello", { name }),
});

// `createStores` demands the registered ports (plus any a store annotates for itself).
const stores = createStores([greeting, profile], {
  engine: {
    profile: async () => {
      throw new ClassifiedFailure({ code: "signed-out" });
    },
  },
});
const { resource } = stores.get(profile);
await resource.load();
resource.snapshots.get(); // { status: "unavailable", reason: "signed-out" }
stores.endScope("session"); // Clear the profile and editing state on sign-out.
```

### Scoped resets

Give each scoped declaration a non-empty string as its `scope` and call `onEndScope(reset)` exactly once, synchronously inside `create`. Missing, duplicate, late and unscoped registrations throw `StoreGraphError`. Construction failures dispose stores built so far.

`stores.endScope(scope)` runs matching resets in reverse creation order in one `batch`. Call it repeatedly while subscribers stay attached. If a reset throws, the remaining resets still run. After the batch flushes, the registry rethrows a single failure or combines multiple failures in an `AggregateError`. Disposing the registry stops the walk and disables further resets.

### Ports and dependencies

- **Ports** come from `Register` (module augmentation, as above), so an unannotated `create({ ports })` is typed. A store that needs something else annotates its context, for example `create: (context: StoreContext<"audit", unknown, AuditPorts>) => ...`. `createStores` then demands both.
- **Dependencies** are names or declarations. A declaration types its entry in `deps` with what that store creates; a name reads as `unknown`. The token records names either way.

## Notes

- Store boundaries (where an unobserved cleanup waits) are named policies from `@usespice/scheduling`, which also holds the task, retry, deadline, debounce, idle, ttl and serial policies.

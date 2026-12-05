# @usespice/react

React 19 bindings for `@usespice/core` stores, built on `useState` and effects rather than `useSyncExternalStore`, so transition commits stay transitions.

- Every store has **one shared commit subscription** (a fan-out) however many components read it. A `default` commit renders urgently; a `transition` commit is delivered inside one `startTransition`, so React can keep the shown UI and interrupt it.
- Each render shows **one snapshot** per binding (no tearing). Equal selections never re-render; selector errors rethrow during render, so error boundaries catch them.
- **Demand follows passive effects**: a mounted reader observes the store (starting its loading); a reader in a hidden `<Activity>` stops observing but keeps receiving commits, and catches up by version when shown.
- **Resources suspend once**: the first load suspends; later reloads keep showing the last settled snapshot.

## API

| Export | What it does |
| --- | --- |
| `<StoresProvider stores>` | Makes a `createStores` registry available to declaration reads. |
| `useStoreHandle(declaration)` | The object the declaration's `create` returned. |
| `useStoreValue(source, selector?, equals?)` | Reads a declaration, a store, a resource (as its settled snapshot) or a `{ value }` handle whose value is either. |
| `useMemberValue(parent, key, selector?, equals?)` | Reads a family member (a store, a resource, or a handle of either), creating it during render (as a transition) when absent; `null` while it cannot exist (a read-only parent). |
| `useCommittedCallback(fn)` | A stable function that always calls the latest committed `fn`. |
| `useExternalCoupling(effect, deps?)`, `useVisibleCoupling(effect, deps?)` | `useEffect`/`useLayoutEffect` keyed on the effect's identity (or `deps`); the layout one only holds while visible. |
| `useRenderCommitted(fn)` | Runs after every commit of the component. |
| `StoresProviderMissingError` | Thrown when a declaration is read without a provider. |

The coupling hooks key on the closure itself, which assumes the React Compiler memoizes it. Without the compiler, pass `deps` or memoize the effect.

## Example

```tsx
import { createStore, createStores, declareStore } from "@usespice/core";
import { StoresProvider, useStoreHandle, useStoreValue } from "@usespice/react";

const counter = declareStore({
  name: "counter",
  dependencies: [],
  create: ({ name }) => {
    const value = createStore(0, { name });
    return {
      value,
      increment: () =>
        value.update((count) => count + 1, { commit: "transition" }),
    };
  },
});

const Counter = () => {
  const { increment } = useStoreHandle(counter);
  const even = useStoreValue(counter, (count) => count % 2 === 0);
  return (
    <button onClick={increment} type="button">
      {even ? "even" : "odd"}
    </button>
  );
};

const stores = createStores([counter], {});

export const App = () => (
  <StoresProvider stores={stores}>
    <Counter />
  </StoresProvider>
);
```

## Notes

- Phase 1 ships the four public coupling hooks. The internal keyed-coupling, mutation-stamp, presenter and transition-mirror hooks only serve navigation and render tracing, so they come with phase 2.
- The hooks are written by hand and need no compiler; `useCommittedCallback` keeps the latest function in a ref written by an insertion effect instead of storing a `useEffectEvent` function, which React's lint rules forbid.

# @usespice/react

React 19 bindings for `@usespice/core` stores, built on `useState` and effects rather than `useSyncExternalStore`, so transition commits stay transitions.

- Every store has **one shared commit subscription** (a fan-out) however many components read it. A `default` commit renders urgently; a `transition` commit is delivered inside one `startTransition`, so React can keep the shown UI and interrupt it.
- Each read shows **one snapshot** of its store. Separate reads can show different versions until a pending transition lands, however long it suspends: one that mounts, switches stores or changes its selector meanwhile can already show the newest value. Select values that must match in one call (with `contentEquals`).
- An equal selection skips a render but retains the newest snapshot and version, and lets the older ones go. Changing the selector reads that snapshot immediately. Selector errors reach React error boundaries.
- **Demand follows passive effects**: a mounted reader observes the store (starting its loading); a reader in a hidden `<Activity>` stops observing but keeps receiving commits, and catches up by version when shown. A store without `holdCommits` delivers none while hidden, so its reader only catches up after it is shown.
- **Resource values** suspend on first load and keep showing the last settled snapshot during refresh. Use `useMemberSnapshot` to render a family member's loading state directly.

## API

| Export | What it does |
| --- | --- |
| `<StoresProvider stores>` | Makes a `createStores` registry available to declaration reads. |
| `useStoreHandle(declaration)` | The object the declaration's `create` returned. |
| `useStoreValue(source, selector?, equals?)` | Reads a declaration, a store, a resource (as its settled snapshot) or a `{ value }` handle whose value is either. |
| `useMemberValue(parent, key, selector?, equals?)` | Reads a family member (a store, a resource, or a handle of either), creating it during render (as a transition) when absent; `null` while it cannot exist (a read-only parent). |
| `useMemberSnapshot(parent, key, selector?, equals?)` | Reads a resource member's full `ResourceSnapshot<T>`, including `loading` and `previous`, without suspending. Accepts resources and `{ value: resource }` handles. Returns `null` for an absent member of a read-only parent. |
| `useCommittedCallback(fn)` | A stable function that always calls the latest committed `fn`. |
| `useExternalCoupling(effect, deps?)`, `useVisibleCoupling(effect, deps?)` | `useEffect`/`useLayoutEffect` keyed on the effect's identity (or `deps`); the layout one only holds while visible. |
| `useKeyedCoupling(key, run)`, `useVisibleKeyedCoupling(key, run)` | Calls `run(key)` in a passive effect or a layout effect, respectively. Both depend on `[key, run]` and accept a cleanup function as the return value. |
| `useRenderCommitted(fn)` | Runs after every commit of the component. |
| `StoresProviderMissingError` | Thrown when a declaration is read without a provider. |

Keep `run` stable to avoid restarting a keyed coupling on every render. React runs cleanup when the key or callback changes, an `<Activity>` hides the reader, or the component unmounts. Revealing the reader runs setup again with the current key.

`useMemberSnapshot` shares member creation and observation with `useMemberValue`. It subscribes directly to `snapshots` and never calls `promise()`. Arrange loading through observation or an explicit `load()`. A plain store member throws a `TypeError`.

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

- The hooks are written by hand and need no compiler; `useCommittedCallback` keeps the latest function in a ref written by an insertion effect instead of storing a `useEffectEvent` function, which React's lint rules forbid.

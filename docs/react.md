# React

`@usespice/react` binds stores to React 19. It is built on `useState` and effects rather than `useSyncExternalStore`, so a `transition` commit reaches React inside `startTransition` and stays interruptible.

What every binding guarantees:

- **One snapshot per render.** No tearing between reads of the same store.
- **Equal selections never re-render.** Selectors run outside render; a selector that throws rethrows during render, so error boundaries catch it.
- **Demand follows passive effects.** A mounted reader observes the store; a reader in a hidden `<Activity>` stops observing (its loading and watching stop) but keeps receiving commits.
- **One shared subscription per store**, however many components read it.
- **Resources suspend once.** The first load suspends; reloads keep showing the last settled snapshot.

## Providing stores

```tsx
import { createStores } from "@usespice/core";
import { StoresProvider } from "@usespice/react";
import { Suspense } from "react";

import { createPorts } from "@/app/ports";
import { declarations } from "@/app/stores";
import { NoteList } from "@/features/notes/note-list";

const stores = createStores(declarations, createPorts());

export const Root = () => (
  <StoresProvider stores={stores}>
    <Suspense fallback={null}>
      <NoteList />
    </Suspense>
  </StoresProvider>
);
```

With navigation, pass `stores` to `createSpiceApp` instead: `Spice.Root` renders the provider (see [Navigation](navigation.md)).

## Hooks

| Hook | Use it for |
| --- | --- |
| `useStoreValue(source, selector?, equals?)` | Reading a store, a resource (as its settled snapshot), a `{ value }` handle whose `value` is either, or a declaration that creates one of those. |
| `useStoreHandle(declaration)` | The handle a declaration created: commands, member families, extra stores. Never re-renders. |
| `useMemberValue(parent, key, selector?, equals?)` | Reading a family member, creating it during render when absent. `null` when the member cannot exist (a read-only parent). |
| `useCommittedCallback(fn)` | A stable function that always calls the latest committed `fn`. For event handlers passed to stores or other long-lived places. |
| `useExternalCoupling(effect, deps?)` | `useEffect` for coupling to something outside React (a store command that holds a resource while mounted). |
| `useVisibleCoupling(effect, deps?)` | The same at layout timing, and only while visible: torn down when an `<Activity>` hides the subtree. |
| `useRenderCommitted(fn)` | Runs after every commit of the component (focus management). |

The coupling hooks key on the effect's identity, which assumes the React Compiler memoizes the closure. Without the compiler, pass `deps`.

## Reading

```tsx
import { contentEquals } from "@usespice/core";
import { useMemberValue, useStoreHandle, useStoreValue } from "@usespice/react";

import { notes } from "@/features/notes/store";
import { settings } from "@/features/settings/store";

const ThemeLabel = () => {
  // A declaration whose handle has a `value` store.
  const theme = useStoreValue(settings);
  return <span>{theme}</span>;
};

const NoteTitles = () => {
  const { list } = useStoreHandle(notes);
  // A resource with a selector: re-renders only when the titles change.
  const titles = useStoreValue(
    list,
    (snapshot) =>
      snapshot.status === "ready"
        ? snapshot.value.map((note) => note.title)
        : [],
    contentEquals
  );
  return <p>{titles.join(", ")}</p>;
};

const NoteBody = ({ id }: { readonly id: string }) => {
  const { items } = useStoreHandle(notes);
  // A family member (here a resource): suspends on its first load.
  const note = useMemberValue(items, id);
  if (note?.status !== "ready") {
    return null;
  }
  return <article>{note.value.body}</article>;
};
```

Pass `contentEquals` (or your own `equals`) when a selector builds a new array or object.

## Writing

Components call commands from the handle; stores decide the commit kind.

```tsx
import { useStoreHandle } from "@usespice/react";

import { settings } from "@/features/settings/store";

export const ThemeSwitch = () => {
  const { setTheme } = useStoreHandle(settings);
  return (
    <button onClick={() => setTheme("dark")} type="button">
      Dark
    </button>
  );
};
```

Writes during render must be transition commits (`useMemberValue` relies on this).

## Suspense and errors

- Put a `<Suspense>` boundary above the first read of a resource. With navigation, each screen's `loading.tsx` is that boundary.
- A resource never throws its failures: branch on `status` (`ready`, `failed`, `empty`, `unavailable`).
- A selector or render error goes to the nearest error boundary. With navigation, each screen's `error.tsx` is that boundary.

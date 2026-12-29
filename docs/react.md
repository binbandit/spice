# React

`@usespice/react` binds stores to React 19. It is built on `useState` and effects rather than `useSyncExternalStore`, so a `transition` commit reaches React inside `startTransition` and stays interruptible.

What every binding guarantees:

- **One snapshot per read.** A `useStoreValue` call shows one snapshot of its store, never a mix. Separate reads of a store can show different versions until a pending `transition` commit lands, which takes a while if it suspends: a read that mounts, switches stores or changes its selector meanwhile can already show the newest value while the others still show the one before. Select values that must match in one call.
- **Equal selections skip renders.** A skipped write still updates the snapshot and version available to the next selector. Switching from a title to a body after a body-only edit shows the new body immediately. Selector errors reach error boundaries during render.
- **Demand follows passive effects.** A mounted reader observes the store; a reader in a hidden `<Activity>` stops observing (its loading and watching stop) but keeps receiving commits. A store of your own without `holdCommits` delivers none while hidden, so its reader catches up only after it is shown.
- **One shared subscription per store**, however many components read it.
- **Resource values suspend once.** The first load suspends and reloads keep showing the last settled snapshot. A direct snapshot read includes loading and never suspends.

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
| `useMemberSnapshot(parent, key, selector?, equals?)` | Reading a resource member's full snapshot, including `loading` with or without `previous`. Supports a resource or a `{ value: resource }` handle. |
| `useCommittedCallback(fn)` | A stable function that always calls the latest committed `fn`. For event handlers passed to stores or other long-lived places. |
| `useExternalCoupling(effect, deps?)` | `useEffect` for coupling to something outside React (a store command that holds a resource while mounted). |
| `useVisibleCoupling(effect, deps?)` | The same at layout timing, and only while visible: torn down when an `<Activity>` hides the subtree. |
| `useKeyedCoupling(key, run)` | Calling `run(key)` in a passive effect, for example to load data for the selected note. |
| `useVisibleKeyedCoupling(key, run)` | Calling `run(key)` in a layout effect before paint, for example to focus a newly selected editor. |
| `useRenderCommitted(fn)` | Runs after every commit of the component (focus management). |

For the unkeyed hooks, pass `deps` or keep the effect identity stable. Both keyed hooks depend on `[key, run]`. If `run` returns a cleanup, React calls it before replacing the effect, on hide and on unmount. Revealing an `<Activity>` runs setup with the current key. Use a stable function or `useCallback` when only the key should restart the work.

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

Pass `contentEquals` (or your own `equals`) when a selector builds a new array or object. That also lets one call select several values that must match, for example `({ total, items }) => ({ total, count: items.length })`.

### Showing a member's loading state

`useMemberSnapshot` creates a missing member on a writable parent just like `useMemberValue`. It subscribes to the member's `snapshots` store without calling `promise()`. It returns `null` while a read-only parent lacks the key. A member of the wrong kind throws `TypeError`.

Start the read through observation or load it explicitly. This preview loads by note ID and keeps the previous title visible during a refresh.

```tsx
import { valueOf } from "@usespice/core";
import {
  useKeyedCoupling,
  useMemberSnapshot,
  useStoreHandle,
} from "@usespice/react";
import { useCallback } from "react";

import { notes } from "@/features/notes/store";

const NotePreview = ({ id }: { readonly id: string }) => {
  const { items, note } = useStoreHandle(notes);
  const snapshot = useMemberSnapshot(items, id);
  const load = useCallback(
    (key: string) => {
      void note(key).load().catch(reportError);
    },
    [note]
  );
  useKeyedCoupling(id, load);

  if (snapshot === null) {
    return null;
  }
  const title = valueOf(snapshot)?.title;
  return (
    <span aria-busy={snapshot.status === "loading"}>
      {title ?? snapshot.status}
    </span>
  );
};
```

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

- Put a `<Suspense>` boundary above the first resource read with `useStoreValue` or `useMemberValue`. With navigation, each screen's `loading.tsx` is that boundary.
- A resource never throws its failures: branch on `status` (`ready`, `failed`, `empty`, `unavailable`).
- A selector or render error goes to the nearest error boundary. With navigation, each screen's `error.tsx` is that boundary.

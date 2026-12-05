# Testing apps

Spice apps test well in layers, because state lives outside React and the backend sits behind typed edges.

| Layer | What it proves | Tools |
| --- | --- | --- |
| Backend | Handlers, validation and failure codes. | The real `serveEdge` over `@usespice/transport-memory`. |
| Stores | Loading, demand, commands, pushes. | `createStores` with ports bridged over the memory transport. |
| Components | Rendering, Suspense, interaction. | React Testing Library with `happy-dom`, inside a `StoresProvider`. |
| The running app | It works for a user. | `bun run dev`, a browser, and `spice-devtools`. |

The starter (`bun create spice-app`) ships examples of the first three with `bun test`.

## Backend and stores over the memory transport

Serve the real edge, bridge a real client, build the real stores. Nothing is mocked except where the data lives. The starter keeps this wiring in one file:

```ts file=src/test/memory-app.ts
// src/test/memory-app.ts
import { createStores } from "@usespice/core";
import { bridgeEdge } from "@usespice/rpc";
import { createMemoryTransport } from "@usespice/transport-memory";

import { declarations } from "@/app/stores";
import { serveNotes } from "@/backend/notes";
import type { Note } from "@/edges/notes";
import { notesEdge } from "@/edges/notes";

export const memoryBackend = (initial?: readonly Note[]) => {
  const memory = createMemoryTransport<"test">();
  serveNotes(memory.server, initial);
  return bridgeEdge(notesEdge, memory.connect("test"));
};

export const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
};

// Every store the app has, over the in-memory backend. createStores demands the full AppPorts.
export const memoryStores = (initial?: readonly Note[]) =>
  createStores(declarations, {
    notes: memoryBackend(initial),
    storage: memoryStorage(),
  });
```

```ts
import { expect, test } from "bun:test";

import { notes } from "@/features/notes/store";
import { memoryStores } from "@/test/memory-app";

test("a created note appears in the list", async () => {
  const handle = memoryStores().get(notes);
  await handle.list.load();
  await handle.create("Groceries");
  await handle.list.refresh();
  const snapshot = handle.list.snapshots.get();
  expect(
    snapshot.status === "ready" ? snapshot.value.map((note) => note.title) : []
  ).toContain("Groceries");
});
```

The memory transport runs handlers synchronously and structured-clones every payload, so values that could not cross a real `MessagePort` fail here too.

## Demand

Demand is part of behavior: test it. A store that should load only while observed has not called its edge before someone subscribes.

```ts
import { expect, test } from "bun:test";

import { notes } from "@/features/notes/store";
import { memoryStores } from "@/test/memory-app";

test("the list loads only once observed", async () => {
  const handle = memoryStores().get(notes);
  expect(handle.list.snapshots.get().status).toBe("loading");
  const stop = handle.list.snapshots.subscribe(() => null);
  await handle.list.load();
  expect(handle.list.snapshots.get().status).toBe("ready");
  stop();
});
```

## Time

Policies and resources take a `clock`. Pass a manual one in tests instead of sleeping:

```ts
import type { Clock } from "@usespice/scheduling";

const manualClock = () => {
  let now = 0;
  const timers = new Set<{ at: number; run: () => void }>();
  const clock: Clock = {
    now: () => now,
    monotonicNow: () => now,
    schedule: (delayMs, run) => {
      const timer = { at: now + delayMs, run };
      timers.add(timer);
      return { dispose: () => timers.delete(timer) };
    },
  };
  const advance = (ms: number) => {
    now += ms;
    for (const timer of [...timers].filter((t) => t.at <= now)) {
      timers.delete(timer);
      timer.run();
    }
  };
  return { clock, advance };
};
```

## Components

Register a DOM before the tests run:

```toml
# bunfig.toml
[test]
preload = ["./test/setup.ts"]
```

```ts
// test/setup.ts
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register();
```

The starter's `test/setup.ts` also provides `virtual:spice/catalog` (what the `spice()` Vite plugin serves in the app) with a Bun plugin, so tests can build the whole app.

```tsx
import { expect, test } from "bun:test";

import { act, render, screen } from "@testing-library/react";
import { StoresProvider } from "@usespice/react";
import { Suspense } from "react";

import { NoteList } from "@/features/notes/note-list";
import { memoryStores } from "@/test/memory-app";

test("lists notes", async () => {
  await act(async () => {
    render(
      <StoresProvider stores={memoryStores()}>
        <Suspense fallback="loading">
          <NoteList />
        </Suspense>
      </StoresProvider>
    );
    await Promise.resolve();
  });
  expect(await screen.findByText("Welcome to Spice")).toBeDefined();
});
```

Render inside an awaited `act`: React 19 retries a suspended boundary only then. `NoteList` renders links, so in the starter this test renders the whole app instead (`render(<Root app={createApp({ ports })} />)`, in `src/features/notes/note-list.test.tsx`).

## The catalog

Discovery reports every problem in the `features/` tree at once. A test that builds the app catches a misnamed file or a bad params schema before it boots:

```ts
import { expect, test } from "bun:test";

import { createApp } from "@/app/app";
import { memoryBackend, memoryStorage } from "@/test/memory-app";

test("the app builds its catalog", () => {
  const app = createApp({
    ports: { notes: memoryBackend(), storage: memoryStorage() },
  });
  expect(app.catalog.entrypoints.length).toBeGreaterThan(0);
});
```

## The running app

Unit tests do not prove the app works. Before calling a feature done:

1. `bun run dev`, open the page, and use the feature the way a user would, in light and dark.
2. `spice-devtools stores 'feature*'` to confirm the stores you expect exist, have subscribers only while their screen is shown, and hold the values you expect (`spice-devtools read <store>`).
3. `spice-devtools watch 'feature*'` while you interact, to see which commits are `default` and which are `transition`.

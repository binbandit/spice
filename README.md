<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo/orni-logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="assets/logo/orni-logo-light.svg">
    <img src="assets/logo/orni-logo-light.svg" alt="Orni - a four-winged ornithopter with a canopy cutout beside the lowercase orni wordmark" width="480">
  </picture>
</p>

<p align="center"><strong>State outside React, delivered the way React wants it.</strong></p>

Orni is a framework for large React 19 apps whose data lives somewhere else: a worker, a Rust core, a server. Stores load only while something on screen reads them, writes say whether they are urgent, every call to the backend goes through a typed edge, and screens are files.

## Why Orni

- **Demand-driven stores.** A store starts loading when its first reader mounts and stops a microtask after the last one leaves. Views hidden in `<Activity>` stop asking. Nothing loads because a module was imported.
- **Two kinds of commit.** A `default` write renders urgently. A `transition` write is delivered inside `startTransition`, so React can keep showing the current screen and interrupt the work. Orni does not use `useSyncExternalStore`, which is what keeps that distinction alive.
- **Typed RPC edges.** One `declareRpcEdge` types the client and the server, validates arguments with Standard Schema on the server, and replies with an envelope. The same edge runs in memory, over a `MessagePort`, or against a Rust core in Tauri.
- **File-based navigation.** `features/<feature>/<slot>/entrypoint.ts` declares a screen with typed params, loaders, guards and availability. Links are values, history persists, and panes and tabs are built in.
- **Inspectable while it runs.** The devtools overlay shows every store, commit and edge, and the `orni-devtools` CLI lets a coding agent read values and navigate a running app.

## 60 seconds

```sh
bun create orni-app my-app
cd my-app
bun install
bun run dev
```

A store, a backend edge, and a component that reads both:

```tsx
import { createResourceStore, declareStore } from "@orni/core";
import { useStoreValue } from "@orni/react";
import { declareRpcEdge, rpcMethod } from "@orni/rpc";
import type { EdgeClient } from "@orni/rpc";

interface Note {
  readonly id: string;
  readonly title: string;
}

// The contract both sides import.
export const notesEdge = declareRpcEdge("notes", {
  methods: { list: rpcMethod<readonly Note[]>().noArgs },
});

// What every store's `create` receives as `ports`, registered once for the whole app.
interface AppPorts {
  readonly notes: EdgeClient<typeof notesEdge>;
}

declare module "@orni/core" {
  interface Register {
    ports: AppPorts;
  }
}

// Built once by `createStores`; loads only while a component reads it.
export const notes = declareStore({
  name: "notes",
  dependencies: [],
  create: ({ name, ports }) =>
    createResourceStore({ name, read: () => ports.notes.list() }),
});

export const NoteList = () => {
  // Suspends on the first load, then branches on the settled snapshot.
  const list = useStoreValue(notes);
  if (list.status !== "ready") {
    return <p>No notes yet.</p>;
  }
  return (
    <ul>
      {list.value.map((note) => (
        <li key={note.id}>{note.title}</li>
      ))}
    </ul>
  );
};
```

The starter wires the rest: the edge served from a web worker, screens under `src/features/`, devtools in development, and tests. Its `AGENTS.md` tells a coding agent how to grow it.

## Packages

| Package | What it is |
| --- | --- |
| [`@orni/core`](packages/core) | Stores, commits, derived stores, resources, families, the store registry. No React, no DOM. |
| [`@orni/react`](packages/react) | `StoresProvider`, `useStoreValue`, `useMemberValue` and the coupling hooks. |
| [`@orni/rpc`](packages/rpc) | `declareRpcEdge`, `bridgeEdge`, `serveEdge`, validators, trust policies. |
| [`@orni/navigation`](packages/navigation) | Entrypoints, surfaces, links, loaders, leave guards, tilesets, history, `createOrniApp`, `Orni.Root`, the `orni()` Vite plugin. |
| [`@orni/deep-links`](packages/deep-links) | A strict, versioned URL grammar and the intake for links from the OS. |
| [`@orni/scheduling`](packages/scheduling) | Retry, deadline, debounce, serial and boundary policies behind one clock. |
| [`@orni/devtools`](packages/devtools) | The overlay, the standalone panel, and the agent bridge with its `orni-devtools` CLI. |
| [`@orni/transport-memory`](packages/transport-memory) | Edges in one realm: tests, single-context apps. |
| [`@orni/transport-message-port`](packages/transport-message-port) | Edges over workers, iframes, `worker_threads` and Electron ports. |
| [`@orni/transport-tauri`](packages/transport-tauri) | The webview side of edges served by a Tauri core. |
| [`@orni/transport-frames`](packages/transport-frames) | The frame protocol the message transports and the Rust crates share. |
| [`create-orni-app`](packages/create-orni-app) | `bun create orni-app`. |
| [`orni-edge`, `orni-edge-tauri`](crates) | Serve edges from Rust, and from a Tauri 2 core. |

## Docs

- [Concepts](docs/concepts.md): stores and commits, demand, derived stores, resources, families, the registry.
- [React](docs/react.md) · [RPC edges and transports](docs/rpc.md) · [Navigation](docs/navigation.md) · [Deep links](docs/deep-links.md) · [Scheduling](docs/scheduling.md) · [Devtools](docs/devtools.md) · [Testing](docs/testing.md)
- [Building an app](docs/agents/building-an-app.md): the conventions, for people and coding agents.
- For agents: [`llms.txt`](llms.txt) and the installable skill in [`skills/orni`](skills/orni/SKILL.md).

Contributing: see [AGENTS.md](AGENTS.md).

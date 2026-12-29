# Building an app on Spice

The conventions for a Spice app, written so a coding agent can build and extend one without reading Spice's source. Start a new app with `bun create spice-app my-app`; everything below matches that starter.

## The shape of an app

```
src/
  main.tsx                     devtools first (dev only), then boot
  app/
    ports.ts                   edge clients + browser APIs, built once
    stores.ts                  the list of every store declaration
    app.ts                     createStores + createSpiceApp
    urls.ts                    screen <-> browser URL (toUrl / fromUrl)
    boot.tsx                   renders the app, connects browser history
    root.tsx                   <Spice.Root> and the slots
    shell.tsx                  the frame around screens (sidebar, theme)
    deps.ts                    the `deps` type loaders and preloads receive
  edges/<name>.ts              RPC contracts (declareRpcEdge): shared by UI and backend
  backend/                     the process that serves edges (a worker here; a Rust core or server elsewhere)
  features/<feature>/
    store.ts                   declareStore: the feature's state, resources, families, commands
    <slot>/entrypoint.ts       a screen; <slot> is workspace, overlay, or a declared surface
    <slot>/view.tsx            its view (default export); loading.tsx, error.tsx, layout.tsx beside it
    <slot>/<child>/entrypoint.ts   a nested screen
    *.tsx                      components the feature offers to the shell or other screens
    *.test.ts(x)               tests beside what they test
  ui/                          shared presentational components, no stores
  test/                        test wiring (memory backend, storage)
```

Data flows one way:

```
backend --(edge)--> store (in features/<f>/store.ts) --(hooks)--> components
components --(commands from useStoreHandle)--> store --(edge)--> backend
```

## Rules

1. **Components never talk to the backend.** No edge calls, no `fetch` in components. A component reads stores and calls commands.
2. **Each feature owns one `store.ts`.** It declares one store (`declareStore`) whose handle holds everything the feature knows: resources, families, plain stores and commands. Other features read it through its declaration.
3. **Loading is demand-driven.** Start subscriptions and watches in `onObserved` and return the cleanup. Use resources for anything read from the backend. Never start loading from a component effect or at import time.
4. **Pick the commit on purpose.** `default` for direct responses to input. `transition` for data from the backend (resources and `ingest` already default to it) and for writes during render.
5. **Name everything.** The handle's `value` store takes the declaration's `name`; other stores are `<name>.<part>`; family members are `<family>:<key>`. Devtools, agents and errors use these names.
6. **The edge is the contract.** Change `src/edges/` first, then the server, then the store. Arguments are validated on the server; expected failures use `fail(code, detail)` with a `<feature>/<reason>` code.
7. **Screens are files.** Never register routes by hand. Links are values from `entry.link(params)`; navigate with `<Link>` or `useAppNavigation()`.
8. **Imports use `@/`.** Never `../`.
9. **Without the React Compiler**, pass `deps` to `useExternalCoupling` and `useVisibleCoupling`, and keep `run` stable in `useKeyedCoupling` and `useVisibleKeyedCoupling`.

## Add a feature

1. Write the contract, if the feature needs the backend:

   ```ts file=src/edges/tags.ts
   // src/edges/tags.ts
   import {
     declareRpcEdge,
     rpcMethod,
     rpcString,
     rpcType,
   } from "@usespice/rpc";

   export interface Tag {
     readonly id: string;
     readonly label: string;
   }

   export const tagsEdge = declareRpcEdge("tags", {
     methods: {
       list: rpcMethod<readonly Tag[]>().noArgs,
       add: rpcMethod<Tag>().args({ label: rpcString() }),
     },
     events: rpcType<{ changed: { readonly tags: readonly Tag[] } }>(),
   });
   ```

2. Serve it in the backend:

   ```ts file=src/backend/tags.ts
   // src/backend/tags.ts
   import { serveEdge } from "@usespice/rpc";
   import type { EdgeServer, EventsOf, ServerTransport } from "@usespice/rpc";

   import { tagsEdge } from "@/edges/tags";
   import type { Tag } from "@/edges/tags";

   export const serveTags = <Sender>(transport: ServerTransport<Sender>) => {
     const tags: Tag[] = [];
     const server: EdgeServer<EventsOf<typeof tagsEdge>> = serveEdge(tagsEdge, {
       transport,
       trust: {
         page: { kind: "open", why: "the worker only talks to its page" },
       },
       handlers: {
         list: { trust: "page", run: () => tags },
         add: {
           trust: "page",
           run: ({ label }, _sender, { fail }) => {
             if (label.trim() === "") {
               throw fail("tags/empty-label", "a tag needs a label");
             }
             const tag = { id: crypto.randomUUID(), label };
             tags.push(tag);
             server.emit("changed", { tags });
             return tag;
           },
         },
       },
     });
     return server;
   };
   ```

   and call `serveTags(server.transport)` in `src/backend/worker.ts`.

3. Add the client to the app's ports in `src/app/ports.ts`, in the `AppPorts` interface and in `createPorts()`:

   ```ts file=src/app/ports.ts
   // src/app/ports.ts
   import type { EdgeClient } from "@usespice/rpc";
   import { bridgeEdge } from "@usespice/rpc";
   import { connectPort } from "@usespice/transport-message-port";

   import { notesEdge } from "@/edges/notes";
   import { tagsEdge } from "@/edges/tags";

   export interface AppPorts {
     readonly notes: EdgeClient<typeof notesEdge>;
     readonly storage: Pick<Storage, "getItem" | "setItem">;
     readonly tags: EdgeClient<typeof tagsEdge>; // new
   }

   declare module "@usespice/core" {
     interface Register {
       ports: AppPorts;
     }
   }

   export const createPorts = (): AppPorts => {
     const worker = new Worker(
       new URL("../backend/worker.ts", import.meta.url),
       {
         name: "backend",
         type: "module",
       }
     );
     const backendTransport = connectPort(worker);
     return {
       notes: bridgeEdge(notesEdge, backendTransport),
       storage: localStorage,
       tags: bridgeEdge(tagsEdge, backendTransport), // new
     };
   };
   ```

   The `Register` augmentation makes `AppPorts` the `ports` every store's `create` receives, so `ports.tags` is typed in the store below with no annotation. One worker, one `connectPort` transport, many edges: reuse the transport for every edge the worker serves.

4. Declare the store:

   ```ts file=src/features/tags/store.ts
   // src/features/tags/store.ts
   import {
     contentEquals,
     createResourceStore,
     declareStore,
   } from "@usespice/core";

   export const tags = declareStore({
     name: "tags",
     dependencies: [],
     create: ({ name, ports }) => {
       const list = createResourceStore({
         name: `${name}.list`,
         read: () => ports.tags.list(),
         quietRevalidation: { isSameValue: contentEquals },
         // While anything shows the list, take the backend's pushes.
         onObserved: () =>
           ports.tags.subscribe({
             changed: (event) => list.ingest(event.tags),
           }),
       });
       return {
         list,
         add: (label: string) => ports.tags.add({ label }),
       };
     },
   });
   ```

5. Register it in `src/app/stores.ts`: `export const declarations = [notes, settings, tags] as const;`. If `createPorts()` misses a port, it fails to type-check and names it.

6. Read it in a component:

   ```tsx file=src/features/tags/tag-list.tsx
   // src/features/tags/tag-list.tsx
   import { useStoreHandle, useStoreValue } from "@usespice/react";

   import { tags } from "@/features/tags/store";

   export const TagList = () => {
     const { list } = useStoreHandle(tags);
     const snapshot = useStoreValue(list); // suspends on the first load
     if (snapshot.status === "failed") {
       return <p>Tags could not load.</p>;
     }
     if (snapshot.status !== "ready") {
       return null;
     }
     return (
       <ul>
         {snapshot.value.map((tag) => (
           <li key={tag.id}>{tag.label}</li>
         ))}
       </ul>
     );
   };
   ```

   Render it under a `<Suspense>` boundary (a screen's `loading.tsx` is one).

## Choosing a store shape

| You have | Use |
| --- | --- |
| Local UI or preference state | `createStore(initial, { name })`, written by commands. |
| A value read from the backend | `createResourceStore({ read })`; `ingest` pushes; `refresh` or `invalidate` to re-read. |
| One of many things by id (a note, a user, a thread) | A family of resources: `createStore(storeFamily({ create, keep, onObserved }), { name })`, read with `useMemberValue(handle.items, id)` (or `useMemberSnapshot` to show loading states without suspending). |
| A value computed from other stores | `createDerivedStore({ name, read: (get) => ... })`. |
| A per-id server watch | The family's `onObserved({ key })` starts it and returns the stop. |
| Stores that reset together (sign-out, workspace switch) | Give each `declareStore` a shared `scope`, register its reset with `onEndScope(reset)`, and call `stores.endScope(scope)`. |

Families keep members forever unless `keep` collects them; for per-id data use a TTL (`createTtlPolicy` from `@usespice/scheduling`) as the starter does.

## Add a screen

1. Create `src/features/<feature>/workspace/entrypoint.ts`:

   ```ts
   import { defineEntrypoint } from "@usespice/navigation";
   import type { NavContext } from "@usespice/navigation";
   import { rpcObject, rpcString } from "@usespice/rpc";

   import type { AppDeps } from "@/app/deps";
   import { tags } from "@/features/tags/store";

   export default defineEntrypoint({
     params: rpcObject({ id: rpcString() }),
     preload: (_link, { deps }: NavContext<AppDeps>) => {
       void deps.stores.get(tags).list.load();
     },
   });
   ```

2. Create `view.tsx` beside it, default-exporting the component. Type its props from the entrypoint, `({ params }: ViewPropsOf<typeof entry>)` with `import type entry from "./entrypoint"` (as an `@/` path), so they follow the declaration.
3. Optionally add `loading.tsx` (Suspense fallback), `error.tsx` (gets `{ error, retry }`), `layout.tsx` (wraps this screen and its nested ones; gets `{ activeChild, children }`).
4. Link to it: `<Link to={entry.link({ id })}>` or `useAppNavigation().open(entry.link({ id }))`. Import the entrypoint's default export as `entry`. If the screen should have a browser URL (it is in the workspace and worth bookmarking), add it to `toUrl` and `fromUrl` in `src/app/urls.ts`. To know what a slot shows, read it from `useAppNavigation()` (`workspace` is a `Link | null`) and narrow with `entry.is(workspace)`.

The id is `view:<feature>` in the workspace, `overlay:<feature>` in the overlay, `<slot>:<feature>` elsewhere; nested folders append `/<child>`. One `index: true` entrypoint per slot may be the idle screen (the starter uses `Spice.Root home` instead). Use `loader` only to decide whether or where a screen shows (`redirect(...)`, including from mounted tiles); data belongs in stores. Use `availability` for screens that depend on facts (signed in, a plan, a flag), and `useLeaveGuard` for unsaved work.

## Test

- **Backend and stores** over `@usespice/transport-memory`, with the real handlers and the real stores (`src/test/memory-app.ts` in the starter). Load resources explicitly, subscribe where a test depends on demand, and assert snapshots.
- **Components** with Testing Library under happy-dom, rendering inside an awaited `act` (React only retries a suspended boundary inside one).
- **The app** renders in tests too: `createApp({ ports })` with memory ports and `render(<Root app={app} />)`.
- Run `bun run check` (types, lint, tests) before you say you are done.

See [Testing](../testing.md) for more.

## Inspect the running app

`bun run dev` starts the devtools overlay (Alt+Shift+D) and an agent bridge. With a page open:

```sh
bunx spice-devtools pages                      # which pages are connected
bunx spice-devtools stores 'tags*'             # name, kind, version, last commit, status, subscribers
bunx spice-devtools read tags.list             # the current value as JSON
bunx spice-devtools watch 'tags*'              # stream commits while you click around (Ctrl+C to stop)
bunx spice-devtools navigate app 'workspace:view:tags?{"id":"t1"}'
```

Use it to check what tests cannot: that a store exists under the name you expect, that it has subscribers only while its screen is shown (demand), that values match the UI, and that input produces `default` commits while backend data arrives as `transition`.

Then look at the feature in a real browser, light and dark, at real size. A feature is done when it works for a user, not when its tests pass.

## Pitfalls

- **Calling `entry.link()` at module top level** throws `EntrypointLinkBeforeDiscoveryError`: links exist after the catalog is built. Call it in render or handlers.
- **Throwing plain errors from `read`.** Only `ClassifiedFailure` becomes a `failed` snapshot; anything else rejects as a bug. Map expected failures (`EdgeCallFailure` codes) to `ClassifiedFailure` inside `read`.
- **Writing a store during render with a default commit.** Use `{ commit: "transition" }`.
- **Selectors that build new objects** re-render every commit unless you pass `contentEquals` (or your own `equals`).
- **Separate reads of one store** can briefly differ while a transition renders. Select values that must match in one call.
- **Families without `keep`** never release members.
- **Loaders that ignore `signal`.** A superseded open waits for its loader; honor the signal.
- **Params that are not plain data** (class instances, `Date`, functions) give a link with no text; keep params JSON-shaped.
- **Forgetting `@usespice/devtools/install` comes first.** Stores created before it are invisible to devtools.

---
name: spice
description: Build and extend apps on Spice, the React 19 framework with demand-driven stores (@usespice/core, @usespice/react), typed RPC edges (@usespice/rpc and its transports), file-based navigation (@usespice/navigation, features/<feature>/<slot>/entrypoint.ts) and devtools (spice-devtools). Use when creating a Spice app (bun create spice-app), adding a feature, screen, store, resource, family or backend edge to one, debugging a Spice app, or when a project depends on @usespice/* packages or has src/features/**/entrypoint.ts files.
---

# Building with Spice

Spice apps keep state in stores outside React. Stores load only while something reads them, talk to the backend only through typed edges, and screens are files under `src/features/`. Follow the conventions below; they are what keep a Spice app predictable.

## Workflow

1. **Orient.** Read the app's `AGENTS.md`, `src/app/stores.ts` (every store), `src/app/ports.ts` (every edge client) and `src/edges/` (every contract). List `src/features/*/` to see features and screens.
2. **Plan the data path** for the change: which edge method, which store (and which part of its handle), which component. Data flows backend -> edge -> store -> component; commands flow back the same way.
3. **Change in order:** edge contract (`src/edges/`) -> backend handler (`src/backend/`) -> store (`src/features/<f>/store.ts`, registered in `src/app/stores.ts`, ports in `src/app/ports.ts`) -> screen or component.
4. **Test** at the store level over `@usespice/transport-memory` with the real handlers, and render components under happy-dom when UI behavior matters. Run `bun run check`.
5. **Verify in the running app.** `bun run dev`, open the page, use the feature in light and dark. Inspect with `bunx spice-devtools stores '<feature>*'`, `read <store>`, `watch '<feature>*'`. Look at the result at real size; fix anything that looks off.

## Conventions

- Components never call edges or `fetch`. They read with `useStoreValue` / `useMemberValue` / `useMemberSnapshot` (for non-suspending resource family rows) and act with commands from `useStoreHandle(declaration)`.
- One `store.ts` per feature, one `declareStore` in it. The handle: `value` (the main store, named exactly as the declaration) plus other stores (`<name>.<part>`), families (members `<family>:<key>`) and commands. Give stores that reset on account or workspace changes a `scope` and register their reset with `onEndScope(reset)` during `create`; call `stores.endScope(scope)` to reset them in reverse build order inside one batch.
- Ports are app-wide: add a client to `AppPorts` and `createPorts()` in `src/app/ports.ts` (registered on `@usespice/core`'s `Register`), and every `create({ ports })` sees it typed. Do not annotate `create`'s context unless a store needs ports the app does not register.
- `dependencies: [otherDeclaration]` types `deps.<name>` with what that store creates.
- Start subscriptions and watches in `onObserved` and return the cleanup. Never load from a component effect or at import time. To poll, start a `createCadencePolicy` (with `activity: createDocumentActivity()`) there and return its `dispose`. In Node and Bun, `runWithRetry` and deadline `run` keep the process open while waiting. Set `keepEventLoopAlive: false` for background work. Standalone retry `schedule` waits always allow exit.
- Resources for backend data: `createResourceStore({ name, read })`. Pushes go in with `ingest(value)`, `invalidate()` (coalesces into one quiet trailing read if a read is in flight, otherwise heals), or `refresh({ quiet: true })` (with `quietRevalidation` to keep snapshot identity on equal values).
- `default` commits for direct input; `transition` for backend data and for writes during render.
- Screens: `src/features/<feature>/<slot>/entrypoint.ts` (`export default defineEntrypoint({...})`) plus a default-exported `view.tsx`; optional `loading.tsx`, `error.tsx`, `layout.tsx`. Ids: `view:<feature>` (workspace), `overlay:<feature>`, `<slot>:<feature>`, nested `.../<child>`.
- In an embedded app, set `navigation.openInHost(link)` to forward selected links to the host before local availability checks. Return `true` synchronously for links the host handles and `false` for local navigation. Browser URL restores and stack pushes stay local even through redirects.
- Browser URLs: `src/app/urls.ts` maps workspace screens to URLs (`toUrl`) and back (`fromUrl`); `boot.tsx` connects them with `connectBrowserHistory`. Give a new workspace screen a case there. Dialogs (overlay screens) have no URL: open them from a `<button>` with `useAppNavigation().open(entry.link())`, and on close step back (`canGoBack ? back() : close("overlay")`) so browser Back does not reopen them. Steps add up, so step back once per close: from the dialog's `close` event, not from every button press.
- Views type their props from their entrypoint: `ViewPropsOf<typeof entry>`. `src/app/app.ts` registers the app on `@usespice/navigation`'s `Register`, so `useAppNavigation()` types each slot (`single`: `Link | null`, `stack`: `readonly Link[]`); narrow with `entry.is(link)`.
- `spice.config.mjs` names the app (`app.id`, the telemetry service name) and can turn telemetry off; the `spice()` Vite plugin stamps it into the build. Read it with `appId()` after checking `telemetryEnabled()`.
- Render budgets: `createSpiceApp(modules, { budgets: { "workspace:<feature>": ms } })` flags slow renders and loading waits (`spice.over-budget:<budgetId>` on the performance timeline). Traces go to `tracing: otlpSink({ endpoint })`, `portSink(port)`, or `createTileTraceSink(...)` from `@usespice/navigation/tracing`; pair with `createRpcMeasureTap` for bounded RPC timings and `installRenderTraceHookStub` before React loads when attributing fibers.
- Params are a Standard Schema object (`rpcObject({ id: rpcString() })` works) and plain JSON data.
- Expected backend failures: `throw fail("<feature>/<reason>", detail)` in the handler; map them to `ClassifiedFailure` in a resource `read` when the UI should show them.
- `@/` imports everywhere except the `new URL("../backend/worker.ts", import.meta.url)` worker URL.

## Recipes

Each recipe is a whole file in the starter's layout (the notes edge from `src/edges/notes.ts`).

Store with a resource and a push subscription (`src/features/<f>/store.ts`):

```ts
import {
  contentEquals,
  createResourceStore,
  declareStore,
} from "@usespice/core";

export const pinned = declareStore({
  name: "pinned",
  dependencies: [],
  // ports: the app's registered AppPorts (src/app/ports.ts)
  create: ({ name, ports }) => {
    const list = createResourceStore({
      name: `${name}.list`,
      read: () => ports.notes.list(),
      quietRevalidation: { isSameValue: contentEquals },
      // While anything shows the list, re-read it on every push.
      onObserved: () =>
        ports.notes.subscribe({ changed: () => list.refresh() }),
    });
    return { list, create: (title: string) => ports.notes.create({ title }) };
  },
});
```

Family of per-id resources, collected after 30 s unshown:

```ts
import {
  createResourceStore,
  createStore,
  declareStore,
  memberOf,
  storeFamily,
} from "@usespice/core";
import type { MemberContext } from "@usespice/core";
import { createTtlPolicy } from "@usespice/scheduling";

export const drafts = declareStore({
  name: "drafts",
  dependencies: [],
  create: ({ name, ports }) => {
    const unshown = createTtlPolicy({ name: `${name}.unshown`, ttlMs: 30_000 });
    const items = createStore(
      storeFamily({
        create: ({ key }: MemberContext<string>) =>
          createResourceStore({
            name: `${name}.items:${key}`,
            read: () => ports.notes.get({ id: key }),
          }),
        keep: ({ key }, collect) => unshown.arm(key, collect).dispose,
      }),
      { name: `${name}.items` }
    );
    return { items, draft: (id: string) => memberOf(items, id) };
  },
});
// component: const draft = useMemberValue(useStoreHandle(drafts).items, id);
```

Screen with params and a warming preload (`src/features/<f>/workspace/entrypoint.ts`):

```ts
import { defineEntrypoint } from "@usespice/navigation";
import type { NavContext } from "@usespice/navigation";
import { rpcObject, rpcString } from "@usespice/rpc";

import type { AppDeps } from "@/app/deps";
import { notes } from "@/features/notes/store";

export default defineEntrypoint({
  params: rpcObject({ id: rpcString() }),
  preload: ({ params }, { deps }: NavContext<AppDeps>) => {
    void deps.stores.get(notes).note(params.id).load();
  },
});
```

Edge with validation and a typed failure (the contract in `src/edges/`, the handlers in `src/backend/`):

```ts
import { declareRpcEdge, rpcMethod, rpcString, serveEdge } from "@usespice/rpc";
import type { ServerTransport } from "@usespice/rpc";

export const labelsEdge = declareRpcEdge("labels", {
  methods: {
    rename: rpcMethod<string>().args({ id: rpcString(), title: rpcString() }),
  },
});

export const serveLabels = <Sender>(transport: ServerTransport<Sender>) => {
  const labels = new Map<string, string>();
  return serveEdge(labelsEdge, {
    transport,
    trust: { page: { kind: "open", why: "the worker only talks to its page" } },
    handlers: {
      rename: {
        trust: "page",
        run: ({ id, title }, _sender, { fail }) => {
          if (!labels.has(id)) {
            throw fail("labels/not-found", `no label ${id}`);
          }
          labels.set(id, title);
          return title;
        },
      },
    },
  });
};
```

Store test over the memory transport (`src/test/memory-app.ts` serves the real backend in memory):

```ts
import { expect, test } from "bun:test";

import { notes } from "@/features/notes/store";
import { memoryStores } from "@/test/memory-app";

test("the list loads", async () => {
  const handle = memoryStores().get(notes);
  await handle.list.load();
  expect(handle.list.snapshots.get().status).toBe("ready");
});
```

## Pitfalls

- `entry.link()` at module top level throws `EntrypointLinkBeforeDiscoveryError`; call it in render or handlers.
- `useStoreValue(declaration)` reads the handle's `value` (a store, or a resource as its settled snapshot); read other parts as `useStoreValue(useStoreHandle(declaration).list)`.
- Only `ClassifiedFailure` thrown from `read` becomes a `failed` snapshot; other errors reject.
- A resource read suspends on its first load: put it under `<Suspense>` (a screen's `loading.tsx` counts).
- Selectors returning new arrays or objects need `contentEquals`. Select values that must match in one call: separate reads of a store can differ until a pending transition lands.
- Families without `keep` never collect members.
- Without the React Compiler, give `useExternalCoupling` / `useVisibleCoupling` explicit `deps`, and keep `run` stable in `useKeyedCoupling` / `useVisibleKeyedCoupling`.
- Loaders must honor their `signal`.
- `@usespice/devtools/install` must load before the first store, or devtools miss stores.
- A new store not added to `src/app/stores.ts` throws when read (`createStores` never built it).

## Reference

In the Spice repo (or `node_modules/@usespice/*/README.md` in an app):

- `docs/agents/building-an-app.md`: the full conventions and a worked feature.
- `docs/concepts.md`: stores, commits, demand, derived stores, resources, families, the registry.
- `docs/react.md`, `docs/rpc.md`, `docs/navigation.md`, `docs/deep-links.md`, `docs/scheduling.md`, `docs/devtools.md`, `docs/testing.md`.
- `llms.txt`: an index of all of the above.

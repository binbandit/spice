# Building this app

This is a Spice app: React 19 screens over stores that live outside React, talking to a backend through typed edges. If you can, install the Spice skill (`skills/spice` in the Spice repo) and read `docs/agents/building-an-app.md` there; this file is the short version for this app.

## Commands

| Command | What it does |
| --- | --- |
| `bun run dev` | Vite dev server, the devtools overlay (Alt+Shift+D) and the agent bridge. |
| `bun run check` | Type-check, lint and test. Run it before you say you are done. |
| `bun test` | Tests only (`bun test src/features/notes` for one feature). |
| `bun run fix` | Format and fix lint. |
| `bunx spice-devtools stores` | List the running app's stores (needs `bun run dev` and an open page). |

## Layout

```
src/
  main.tsx                 entry: devtools first (dev only), then boot
  app/                     wiring only: ports, the store list, the app, the shell around screens
    ports.ts               edge clients and browser APIs handed to stores
    stores.ts              every store declaration (add new ones here)
    app.ts                 createStores + createSpiceApp
    urls.ts                the browser URL of each screen that has one (/notes/<id>)
    boot.tsx               renders the app and connects browser history
    root.tsx, shell.tsx    Spice.Root, the sidebar frame, theme
  edges/                   RPC contracts: the only thing UI and backend share
  backend/                 the backend worker and its services (serves edges)
  features/<feature>/
    store.ts               the feature's declareStore: state, resources, families, commands
    <slot>/entrypoint.ts   a screen (workspace = main area, overlay = modal)
    <slot>/view.tsx        its view; loading.tsx and error.tsx beside it
    *.tsx                  components the feature exports to the shell or other screens
    *.test.ts(x)           tests next to what they test
  ui/                      small shared presentational pieces
  test/                    test wiring (memory backend)
```

## Rules

1. **Data flows one way: backend -> edge -> store -> component.** Components never call edges or `fetch`. They read stores (`useStoreValue`, `useMemberValue`, `useMemberSnapshot`) and call commands from `useStoreHandle(declaration)`.
2. **Stores load on demand.** Start subscriptions in `onObserved` (return the cleanup), read through resources. Never load in a component effect. In Node and Bun, `runWithRetry` and deadline `run` keep the process open while waiting. Set `keepEventLoopAlive: false` for background work. Standalone retry `schedule` waits always allow exit.
3. **Commits.** Use `default` for direct responses to input, `transition` (the default for resources and `ingest`) for data from the backend. Select values that must match in one `useStoreValue` call (with `contentEquals`): separate reads can differ until a pending transition lands.
4. **Name every store** (`name` for the handle's `value` store, `<name>.<part>` for the rest, `<family>:<key>` for members) so devtools and agents can find it.
5. **Change the contract in `src/edges/` first**, then the handler in `src/backend/`, then the store. The server validates arguments; `fail(code, detail)` for expected failures.
6. **Screens are files.** `src/features/<feature>/<slot>/entrypoint.ts` + `view.tsx`. Never hand-register routes. Use `<Link to={entry.link(params)}>` and `useAppNavigation()`.
7. Without the React Compiler, pass `deps` to `useExternalCoupling` and `useVisibleCoupling`, and keep `run` stable in `useKeyedCoupling` and `useVisibleKeyedCoupling`.
8. Imports use `@/` (`@/features/notes/store`), never `../`.

## Recipes

- **New feature**: `src/features/<name>/store.ts` (declareStore), add it to `src/app/stores.ts`, add any ports it needs to `src/app/ports.ts`, then a screen folder.
- **New screen**: `src/features/<feature>/workspace/entrypoint.ts` with `defineEntrypoint({ params })` and a default-exported `view.tsx`. Its id is `view:<feature>`; nested folders give `view:<feature>/<child>`. Overlays go in `overlay/`.
- **Embedded app**. In `src/app/app.ts`, use `navigation.openInHost(link)` if the parent window opens some screens. Return `true` for links you send to the parent and `false` to open locally. Browser startup and Back restore screens locally.
- **New backend call**: add the method to the edge in `src/edges/`, implement it in `src/backend/`, expose it as a command or resource in the feature's store, test it over the memory transport (`src/test/memory-app.ts`).
- **Server push**: `server.emit(event, payload)` in the backend; in the store, subscribe inside `onObserved` and `ingest` into a resource, `invalidate` it, or `refresh` it.

## Verify like a user

After a change, run `bun run check`, then `bun run dev` and use the feature in a browser, in light and dark (Settings). With the page open:

```sh
bunx spice-devtools stores 'notes*'     # does the store exist, is it observed only while shown?
bunx spice-devtools read notes.list      # what does it hold?
bunx spice-devtools watch 'notes*'       # which commits happen when you click?
```

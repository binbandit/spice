# @usespice/navigation

File-based navigation for React apps built on `@usespice/core`. Entrypoints are folders (`entrypoint.ts`, `view.tsx`, optionally `layout.tsx`, `loading.tsx`, `error.tsx`). A catalog discovers them, and a runtime opens them into named slots (`workspace`, `overlay`, and any you declare). Opens check availability before calling `resolve`, including tabs joining a tileset. A slot open then runs the loader, checks availability again, asks leave guards and commits as a transition. A superseded resolver cannot send a URL to `openExternal`. History, per-key follow memory and tilesets (panes of tabs) all live in one canonical state.

- **Links are identities.** A link's canonical text is `<slot>:<entrypointId>[?<params JSON>]`, with sorted keys, no `undefined`, `-0` as `0`, and frozen params. Only links this package made (a catalog's `link()`, `parseLocation`, the codecs) have one.
- **Every async step re-checks its ticket.** A newer navigation over the same slot supersedes an older one: its signal aborts, the loader runs it owned are let go, and it resolves `dropped` once its loader settles. It never commits.
- **Opens and history presents commit as transitions**, tagged `<prefix>:open|replace|close|back|forward` plus `<prefix>:workspace-only` or `<prefix>:overlay-only`. They carry no tags at all when neither of those slots changed. Pending tickets, closes and pops commit as default updates.
- **History** holds at most 50 entries and never two equal ones in a row. It keeps only links that can still open (a retained link survives while it is committed), and saved history loads by the same rule. Follow memory holds at most 200 keys per slot.
- **Codecs never throw.** `decodeHistory` and `parseTileSet` return what is valid plus typed drops, re-validated against the current catalog.

## API

| Export | What it does |
| --- | --- |
| `defineEntrypoint({ id?, index?, params?, tileset?, viewBoundary?, availability?, preload?, loader?, resolve? })` | Declares a routable screen. `link(params)`, `uri(params)` and `is(link)` work once a catalog discovered it. |
| `declareSurfaces(kinds, { retain?, follow?, keep?, covers?, persist? })` | Slots beyond `workspace` and `overlay` (both `single`), with every option validated up front. |
| `buildCatalogFromModules(modules, { surfaces?, transcriptCardSchema? })` | Discovery from `import.meta.glob`-style records. It reports every problem in one `CatalogValidationError`. |
| `createNavigationRuntime(catalog, options, { clock? })` | `{ catalog, store, navigation, actions, tilesets, slots }`, see below. |
| `createSpiceApp(modules, { surfaces?, links?, navigation, stores?, clock? })` | Catalog plus runtime plus what `<Spice.Root>` provides. |
| `redirect(link, { history? })`, `external(url)`, `handled()` | What a loader (returns or throws a redirect) or `resolve` hook gives back. |
| `available()`, `hidden()`, `retained(reason)`, `unavailable(reason)` | Availability policy results; the policies along an entry's path fold outermost first. Facts that make a link `unavailable` close the slots and tabs that show it. |
| `locationText`, `sameLink`, `parseLocation(catalog, text)` | Link identity and its inverse. |
| `encodeHistory` / `decodeHistory`, `encodeTileSet` / `parseTileSet`, `listTilePanes`, `focusedTileTab` | Versioned JSON (`HISTORY_CODEC_VERSION`, `TILESET_CODEC_VERSION` = 1). |
| `Spice.Root`, `Spice.Workspace`, `Spice.Overlay`, `Spice.Slot`, `Spice.Tile` | Rendering: slots as `<Activity>` layers (retained recents hidden), tiles kept alive per `keep`. |
| `Link`, `useAppNavigation`, `useNavigationActions`, `useNavigationRuntime`, `useLeaveGuard`, `useMountedTiles`, `usePaneTransition`, `PaneTransition`, `EntrypointBoundary` | React surface. |
| `loadTranscriptCard(card)`, `useTranscriptCard(card)` | A discovered transcript card's view component (`TranscriptCardProps`: `{ entry }`), as a promise or suspending. |
| `spice({ root?, configDir?, preloadGroups? })` from `@usespice/navigation/vite` | Vite plugin: `import { modules } from "virtual:spice/catalog"`. |

### Actions

An embedded app can set `navigation.openInHost(link)` on `createSpiceApp` or `openInHost` on `createNavigationRuntime`. For `open`, `replace` and their redirects, the host sees the normalized link before local availability and `resolve`. Return `true` synchronously to report `"presented"` without recording the destination in local history. Return `false` to continue locally. Stack pushes and history restores, including the initial browser URL, stay local through redirects.

`open(link, { history, disposition, pane, side, activate, index, preview, reveal })`, `replace`, `prepare(link, { cause })` (returns its cancel), `invalidate`, `push` / `pop` (stack slots; pushes run one after another), `close`, `dismiss` (goes back when the entry was opened over the slot), `back` / `forward` / `goTo(steps | key)` and `rekey(slot, { from, to })`. Then the tile actions: `split`, `openInPane`, `moveTab`, `movePane`, `swapPanes`, `resizeSplit`, `closePane`, `focusPane`, `activateTab`, `closeTab`, `pinTab`, `restoreFocus` and `setPanes`. On `actions` they act on the focused tileset; `tileset(id)` and `tilesetOn(slot)` scope them. Last, `createTileset`, `createTilesetAt`, `closeTileset`, `closeTabs`, `retargetTabs` and `reopenClosedTab`.

Steps add up: a `back()`, `forward()` or `goTo(steps)` made while an earlier one is still loading counts from the entry that one is heading to, so two quick Backs go back two entries (the first resolves `"dropped"`). A step with no entry left changes nothing. `goTo(key)` does not count from anything, and the rest goes by the screen the user sees: `canGoBack` and `canGoForward` describe it, `dismiss` goes back at most one entry from it however often it is called, and an open cancels the pending step and lands after it.

`closeTab(paneId, index, { history?, remember?, successor? })` and `closePane(paneId, { history?, remember? })` default to replacing the current focus in history. On a shown route recording tab focus, `history: "push"` adds an entry when focus changes and the row survives. Closing the whole route still replaces the entry. Only accepted closes enter reopen memory. Pass `remember: false` to skip it.

A mounted tile whose loader returns or throws `redirect(target)` shows its loading fallback while the runtime checks every live row containing that source. Copies share one guarded operation. A compatible tab replaces the source in place, including recorded focus. Otherwise the runtime confirms departure and opens the target before removing the source tabs. This replacement defaults to `"replace"` and honors `redirect(target, { history: "push" })`. Leaving the last participating mount cancels pending work.

If the host accepts the redirect after confirmation, the source tabs still close. Closing the last tab of a visible row replaces the current history entry with the slot's idle screen.

The source error view can retry a failed handoff. The package exports `RedirectTargetUnavailableError` for a missing or unavailable target, `RetargetDeclinedError` for a veto and `RedirectTargetFailedError` for a failed replacement. Each carries `target`. Self redirects and chains past `MAX_REDIRECT_HOPS` produce `RedirectLimitError` with `hops`.

## Example

```tsx
// features/chat/workspace/entrypoint.ts
import { defineEntrypoint } from "@usespice/navigation";
import { type } from "arktype";

const params = type({ id: "string" });
export default defineEntrypoint<{ readonly id: string }, Chat>({
  params: { "~standard": params["~standard"] },
  loader: (link, { signal }) => fetchChat(link.params.id, signal),
});

// features/chat/workspace/view.tsx
export default ({ preloaded }: ViewProps<{ readonly id: string }, Chat>) => (
  <ChatView chat={preloaded} />
);

// main.tsx
import { createStore } from "@usespice/core";
import { createSpiceApp, Spice } from "@usespice/navigation";
import { modules } from "virtual:spice/catalog";

const app = createSpiceApp(modules, {
  navigation: {
    facts: createStore({ signedIn: true }, { name: "facts" }),
    onEntrypointError: (error) => console.error(error),
  },
});

export const Shell = () => (
  <Spice.Root app={app} home={Home}>
    <Spice.Workspace />
    <Spice.Overlay />
  </Spice.Root>
);
```

## Typed slots

`declareSurfaces` keeps the kinds it is given, and the type flows through `createSpiceApp` (or `buildCatalogFromModules` and `createNavigationRuntime`) to what the runtime presents. A single slot presents `Link | null`, a stack `readonly Link[]` (empty when nothing is open, in canonical state too), and `workspace` and `overlay` are single by construction. `useAppNavigation()` carries every action except `rekey`, which stays on `useNavigationActions()`. `app.runtime.store.getState().panel` is typed from the app value itself. `app.runtime.store.subscribe(listener)` calls the listener with each event and its canonical state in dispatch order. A listener may navigate: that commits at once and is heard after the event it is reacting to. The first error a listener throws reaches whoever made the outermost dispatch, once every listener has heard everything. React hooks have no app value to infer from, so register the app once:

```ts
declare module "@usespice/navigation" {
  interface Register {
    app: typeof app;
  }
}

const navigation = useAppNavigation();
navigation.workspace; // Link | null
navigation.panel; // readonly Link[], for declareSurfaces({ panel: "stack" })
```

Without a registration, `useAppNavigation()` still types `workspace` and `overlay` as `Link | null`. Slot options are typed too: `declareSurfaces({ panel: "stack" }, { retain: { panle: 1 } })` does not compile.

## Browser history

Desktop shells navigate without URLs; a web app wants real ones. `connectBrowserHistory` from `@usespice/navigation/browser` mirrors the runtime to `window.history`. It is opt-in, and nothing of it runs or loads unless you call it.

```ts
import { connectBrowserHistory } from "@usespice/navigation/browser";

const disconnect = connectBrowserHistory(app.runtime, {
  toUrl: (link) => (chat.is(link) ? `/chat/${link.params.id}` : null),
  fromUrl: (url) => {
    const id = /^\/chat\/(?<id>[\w-]+)$/u.exec(url)?.groups?.id;
    return id === undefined ? null : chat.link({ id });
  },
});
```

- **URLs follow the runtime's own history.** A new history entry pushes a URL and a rewritten one (`replace`) replaces it. A move to an entry the browser holds (`actions.back()`, `goTo`) makes the browser go there too. Each browser entry records the runtime entry it stands for.
- **The browser drives the runtime.** Back and forward (`popstate`) restore the matching runtime entry, leave guards included; when a guard vetoes, the browser returns to where it was. A browser entry the runtime no longer has opens its URL through `fromUrl`.
- **Boot opens the current URL** in place of the first entry, when `fromUrl` maps it.
- **`<Link>` renders `toUrl` hrefs**, unless the app's own link policy maps URLs, so a modified click opens the real URL in a new tab.
- The URL names one slot's link (`slot`, default `workspace`), and the empty slot is `home` (default `/`). URLs are app-relative: `pathname + search + hash`.
- With browser history, leave `navigation.history` persistence off: the browser keeps the history.

## Vite plugin

`spice()` from `@usespice/navigation/vite` serves one virtual module, `virtual:spice/catalog` (also exported as `CATALOG_MODULE`). Its only export, `modules`, holds the records `createSpiceApp` and `buildCatalogFromModules` take: every `entrypoint.ts`, `card.ts`, `loading.tsx` and `error.tsx` under `root` as eager modules, and every `view.tsx` and `layout.tsx` as lazy ones, so views are code-split per entrypoint.

```ts
// vite.config.ts
import { spice } from "@usespice/navigation/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [spice({ root: "/src" })] }); // root defaults to /src
```

Declare the module for TypeScript once in the app:

```ts
declare module "virtual:spice/catalog" {
  export const modules: readonly import("@usespice/navigation").CatalogModule[];
}
```

Without Vite, pass the same records yourself, for example from `import.meta.glob` or a hand-written list of `{ path, module }`.

To emit an optional `spice.preload.json` manifest, pass `preloadGroups` to `spice()`. A `PreloadGroups` map names each group's chunk names or entry module paths. The build includes each chunk's static JS dependencies and CSS. In the browser, `preloadGroups(["editor"], { timeoutMs: 500 })` from `@usespice/navigation/browser` resolves the manifest and assets from `document.baseURI`, adds each normalized URL once as a module or style preload, and returns the manifest. Missing, malformed or slow manifests yield `{}`. `PreloadOptions` accepts a document, a fetch implementation and a timeout in milliseconds (default 1000).

## App identity

An app names itself in `spice.config.mjs` at its root: `export default { app: { id: "notes" }, telemetry: true }` (telemetry defaults to true). The `spice()` plugin stamps that into the build as defines. Other bundlers spread `await spiceDefines(import.meta.dirname)` from `@usespice/navigation/build` into their `define`. At runtime, `telemetryEnabled()` reads the flag and `appId()` the id, which render tracing uses as its service name. A `telemetry: false` app is stamped without an id, so check `telemetryEnabled()` first. `appId()` throws `SpiceAppIdNotStampedError` in a build that carries no id.

## Render tracing

The following opt-in helpers are exported from `@usespice/navigation/tracing`.

- `createTileTraceSink({ onTrace, tileActivations?, requestFrame?, sink? })` produces a `RenderSink` for one runtime. It matches a `TileFocusChange` to the exact tile view commit. A new tab requires a mount. With `tileActivations: true`, an existing or kept tab can also match an update or reveal. Each `TileTrace` contains `kind` (`"open"` or `"activate"`), `tilesetId`, canonical `link`, `boundary`, `startMs`, `commitMs` and `presentedMs`. Presentation uses the next animation frame or the commit time when no frame scheduler exists. Pass `requestFrame: null` for commit time or `sink` to forward ordinary events, and pass `otlp.recordTileTrace` as `onTrace` to export tile spans in the same OTLP batch.
- `createRpcMeasureTap({ quietMs, onTrace, clock? })` returns a `RpcMeasureTap` usable as a client's `measures`. Call `start()` at the beginning of a trace, `touch()` on non-RPC activity and `finish()` to end early. Inactivity also finishes the trace. RPCs never reset the timer. A `RpcTrace` has `rpc` (up to 64 entries with only `edge`, `method`, `ok`, `failureCode`, `startMs`, `durationMs`) and `dropped` (excess count). While idle, `active` is false and `now()` skips the clock. Pass `otlp.recordRpcTrace` as `onTrace` to include those RPC spans in the OTLP batch.
- Before loading React, `installRenderTraceHookStub(globalThis, sampleRate)` sets a frozen session record and installs a minimal fiber hook only if no hook exists. The hook is marked with `RENDER_TRACE_HOOK_STUB` (`Symbol.for(RENDER_TRACE_HOOK_STUB_KEY)`). The rate must be in (0, 1]. A host that already sampled can set `sampled: true` or `false` on its `RenderTraceSession` to reuse the decision.

Every entrypoint view and `layout.tsx` sits in a `<Profiler>`, and a `loading.tsx` fallback is timed: an insertion effect stamps when it appears and a layout cleanup when it leaves. Give the app a sink to get the events:

```ts
import { createStore } from "@usespice/core";
import { createSpiceApp } from "@usespice/navigation";
import { otlpSink } from "@usespice/navigation/tracing";
import { modules } from "virtual:spice/catalog";

export const app = createSpiceApp(modules, {
  navigation: {
    facts: createStore({}, { name: "facts" }),
    onEntrypointError: (error) => console.error(error),
  },
  tracing: otlpSink({ endpoint: "http://localhost:4318/v1/traces" }),
  budgets: { "workspace:notes": 16, home: 50 },
});
```

- Events (`RenderEvent` from `@usespice/core`) name their view: `boundary` (the entrypoint id, `layout:<id>` for its layout, `<boundary>#<link>` inside a tile, `home`), `entrypoint`, `budgetId`, `slot` and `link`. Kinds: `render` (React reports these in development and profiling builds only), `fallback-shown`, `fallback-dismissed` (with `durationMs`), `view-dismissed` (unmounted or hidden), and `first-presented` once, when the first workspace view or home commits.
- `budgets` maps budget ids (`<slot>:<feature>[/<segments>]`, `layout:<slot>:<feature>...`, `home`) to milliseconds. A render or loading wait past its budget says `overBudget: true` and is measured on the performance timeline as `spice.over-budget:<budgetId>`, where browser profilers show it.
- Sinks from `@usespice/navigation/tracing`: `otlpSink({ endpoint, serviceName?, headers?, flushMs? })` posts OTLP protobuf spans (service name: the stamped app id; nothing is sent when the build has `telemetry: false`), and `portSink(port)` posts `{ type: "spice.render-trace", events }` to a `MessagePort`, worker or window. A sink is any `{ record(event) }`.
- A host can trace an app that has no `tracing` option: it sets `globalThis[Symbol.for("spice.render-trace.session")] = { sampleRate, port?, endpoint? }` before the app loads. The app then loads its sink module (only then) and keeps the events from before it loaded. `sampleRate` in (0, 1] is required.
- `app.tracing` resolves to the sink in use (the option, the session's, or null when there is none or the load was sampled out). It rejects when the session record is malformed.
- Off costs nothing: with no sink, budgets or devtools watching, views build no events, and the profilers stay mounted so turning tracing on never remounts a view. A navigation re-renders only the views whose link or slot revision changed.

## Devtools

With a hook installed (`globalThis.__SPICE_DEVTOOLS_HOOK__`), every runtime registers an `app` target named by `options.name` (default `app`):

- `currentLocation()` gives `{ slots: [{ name, kind, committed, pending }], history: { index, entries }, cause }`, with links as location texts and `pending` as `{ text, ticket }`.
- `entrypoints()` gives `[{ id, surface }]`.
- `openLocation(text)` opens a location text (its outcome), or gives `{ ok: false, reason }` when the text does not parse.
- `watchLocation(listener)` calls `listener` on every store change.
- `budgets()` gives the app's budgets, and `watchRenders(listener)` streams its render events while watched.

## Design notes

- **Catalog entries are descriptions.** `CatalogEntry` holds ids, paths and labels. The declaration, its options and the module loaders stay with the runtime, so the public catalog carries no functions.
- **Loader runs are owned.** Opens and prepares own a run. When the last owner lets go before the run settles, its signal aborts. A settled run is never aborted. Views read runs per slot revision, so a newer run (a prepare) never replaces what a committed view shows until the slot commits again, and a run with no mounted view left is dropped. Preparing a link again reuses the value it loaded, an open always loads fresh data, and at most 50 loaded links that nothing shows are kept.
- **Follow memory is write-through:** the row of the live key always holds what the following slot shows. A key change files nothing extra and swaps in the new key's row, or idle when it has none.
- **Keep-alive counts presence.** A tile is mounted (present) and either active or not. It is kept only after being shown, and a release settles a microtask later, so React re-running an effect for an `active` flip reads as hidden, not gone.
- **Boot restore keeps the restored entry and what follows it.** When saved history does not fit the 50-entry limit, the window starts at the saved current entry, moving back only as far as the end of the saved entries requires.
- **Per-key rows are keyed by follow keys.** A `rows: "per-key"` route on a following slot keeps one row per key of the slot it follows; tab opens land in the current key's row, `rekey` moves (or merges) the row before it moves follow memory, and an emptied row keeps one empty pane. See `docs/navigation.md`.

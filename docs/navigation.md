# Navigation

`@usespice/navigation` turns folders into screens. A screen is an **entrypoint**: a declaration file with typed params, optional loaders and guards, and a lazily loaded view. Screens render into named **surfaces** (slots), links are plain values, history persists, and panes and tabs are built in.

## Files

```
src/features/
  notes/
    workspace/                 # feature "notes", shown in the "workspace" slot
      entrypoint.ts            # the declaration (eager)
      view.tsx                 # the screen (lazy)
      layout.tsx               # optional, wraps this screen and its nested ones (lazy)
      loading.tsx              # optional Suspense fallback (eager)
      error.tsx                # optional error view (eager)
      archive/
        entrypoint.ts          # nested: id "view:notes/archive"
        view.tsx
  settings/
    overlay/
      entrypoint.ts            # id "overlay:settings"
      view.tsx
```

- The path grammar is `features/<feature>/<slot>[/<nested>...]/entrypoint.ts`; feature and nested segments are lowercase kebab-case.
- An entrypoint's **id** is `<prefix>:<feature>[/<nested>]`, with prefix `view` for the `workspace` slot, `overlay` for `overlay`, and the slot name otherwise (`page:settings`). `id` in the declaration overrides it.
- A nested entrypoint needs a parent `entrypoint.ts` one folder up. Every entrypoint needs a `view.tsx`.
- Discovery checks the whole tree at once and throws one `CatalogValidationError` listing every problem: duplicate ids, two index entrypoints in a slot, a missing parent or view, bad `params` schemas, and near-miss file names (`views.tsx`, `page.tsx`, `route.ts`).

The `spice()` Vite plugin finds these files and hands them to the catalog:

```ts
// vite.config.ts
import { spice } from "@usespice/navigation/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [react(), spice()] });
```

### Optional preload groups

Name groups of chunks or entry module paths in the plugin options. The build writes `spice.preload.json` with the static imports and CSS for each group. Without `preloadGroups`, the plugin emits no manifest.

```ts
import { spice } from "@usespice/navigation/vite";

export const plugin = spice({
  preloadGroups: { editor: ["src/features/notes/workspace/view.tsx"] },
});
```

When the user is likely to open that screen, request its group in the browser.

```ts
import { preloadGroups } from "@usespice/navigation/browser";

export const warmEditor = () => preloadGroups(["editor"], { timeoutMs: 500 });
```

The browser resolves paths against `document.baseURI`, deduplicates normalized URLs, and inserts `modulepreload` for JS and `preload` with `as="style"` for CSS. Hints do not apply styles. The promise resolves with the `PreloadGroups` manifest or `{}` if missing, invalid or slow. `PreloadOptions` lets you supply `document`, `fetch` and `timeoutMs` (default 1000).

### App identity and discovery

The plugin also stamps the app's identity from `spice.config.mjs` (`export default { app: { id: "notes" } }`, plus `telemetry: false` to opt out) into the build. Read it with `appId()` and `telemetryEnabled()` from `@usespice/navigation`. Other bundlers get the same defines from `await spiceDefines(import.meta.dirname)` (`@usespice/navigation/build`).

`import { modules } from "virtual:spice/catalog"` is that list (declare the module once in `src/env.d.ts`, as the starter does). Without Vite, build the same list yourself (`{ path, module }`, with `view.tsx` and `layout.tsx` as lazy `() => import(...)` loaders) and pass it to `createSpiceApp` or `buildCatalogFromModules`.

## Declaring a screen

```ts
// src/features/notes/workspace/entrypoint.ts
import { defineEntrypoint } from "@usespice/navigation";
import type { NavContext } from "@usespice/navigation";
import { rpcObject, rpcString } from "@usespice/rpc";

import type { AppDeps } from "@/app/deps";
import { notes } from "@/features/notes/store";

export default defineEntrypoint({
  params: rpcObject({ id: rpcString() }),
  // Warm the note while the screen's code loads.
  preload: ({ params }, { deps }: NavContext<AppDeps>) => {
    void deps.stores.get(notes).note(params.id).load();
  },
});
```

```tsx
// src/features/notes/workspace/view.tsx
import type { ViewPropsOf } from "@usespice/navigation";

import { NoteEditor } from "@/features/notes/note-editor";
import type noteEntry from "@/features/notes/workspace/entrypoint";

// params and preloaded are typed from the entrypoint's declaration.
const NoteView = ({ params }: ViewPropsOf<typeof noteEntry>) => (
  <NoteEditor id={params.id} />
);

export default NoteView;
```

Options (all optional):

| Option | What it does |
| --- | --- |
| `params` | A Standard Schema for the link's params (an object schema; `@usespice/rpc` validators and Zod/Valibot objects work). Params must be plain data: they become the link's text. |
| `index: true` | The slot's idle screen: shown when nothing else is open, and what `close` returns to. No params, loader, availability or children. |
| `loader(link, { signal, deps, cause })` | Data the view needs before it shows. Returns a value (the view's `preloaded` prop), or a `redirect(...)` (returned or thrown). Must honor `signal`. |
| `preload(link, { signal, deps, cause })` | Fire-and-forget warming, in parallel with the loader. `cause` is `open`, `restore`, `prepare` or `intent` (hover/focus on a `Link`). |
| `resolve(link, { signal, deps, disposition })` | Runs after availability, before tile placement or loading. Return `redirect(link)`, `external(url)`, `handled()`, or nothing to continue. |
| `availability(facts, link)` | `available()`, `hidden()` (openable, not advertised), `retained(reason)` (stays if open, cannot be opened anew) or `unavailable(reason)` (blocked; open screens and tabs close when facts change). |
| `tileset` | `true` for screens that open as tabs in panes; `"route"` or `{ role: "route", ... }` for the screen that hosts a tileset. |
| `viewBoundary` | Share one error boundary between screens. |

Prefer stores over loaders for data: a resource read in the view suspends into `loading.tsx` and stays live. Use `loader` for what decides _whether_ or _where_ to show the screen (redirects, existence checks), and `preload` to warm stores.

## Links

```ts
import notesEntry from "@/features/notes/workspace/entrypoint";

// In a handler or render, never at module top level (see below).
export const shareNote = (id: string) => {
  const link = notesEntry.link({ id }); // frozen { entrypointId, surface, params }
  return notesEntry.uri({ id }); // 'workspace:view:notes?{"id":"n1"}'
};
```

- `notesEntry.is(link)` narrows any link to this screen's params.
- Links compare by canonical text (`sameLink(a, b)`): keys sorted, `undefined` dropped, `-0` is `0`.
- `parseLocation(catalog, text)` turns text back into a validated link, or a typed failure.
- `link()` works only after the catalog was built (`EntrypointLinkBeforeDiscoveryError` otherwise), so call it in handlers and render, not at module top level.

```tsx
import { Link } from "@usespice/navigation";

import type { NoteSummary } from "@/edges/notes";
import notesEntry from "@/features/notes/workspace/entrypoint";

export const NoteLink = ({ note }: { readonly note: NoteSummary }) => (
  <Link to={notesEntry.link({ id: note.id })}>{note.title}</Link>
);
```

`<Link>` renders a real anchor: modified clicks go to the browser, hover and focus `prepare` the target (`cause: "intent"`), and while the target is resolving it has `aria-busy` and `data-pending`.

## The app

```ts file=src/app/app.ts
// src/app/app.ts
import { createStore, createStores } from "@usespice/core";
import {
  createSpiceApp,
  declareSurfaces,
  decodeHistory,
  encodeHistory,
} from "@usespice/navigation";
import type { HistoryRecord } from "@usespice/navigation";
import { modules } from "virtual:spice/catalog";

import { createPorts } from "@/app/ports";
import { declarations } from "@/app/stores";

const stores = createStores(declarations, createPorts());
// Availability policies read facts: signed-in state, plans, flags.
const session = createStore({ signedIn: false }, { name: "app.session" });

export const app = createSpiceApp(modules, {
  surfaces: declareSurfaces({ page: "single" }, { retain: { workspace: 2 } }),
  stores,
  navigation: {
    facts: session,
    deps: { stores },
    onEntrypointError: ({ entrypointId, phase, error }) =>
      console.error(`${entrypointId} failed in ${phase}`, error),
    history: {
      // Annotated: `app` is still being initialized here.
      load: async (): Promise<HistoryRecord | null> =>
        decodeHistory(
          app.catalog,
          JSON.parse(localStorage.getItem("history") ?? "null")
        ).history,
      save: (history) =>
        localStorage.setItem(
          "history",
          JSON.stringify(encodeHistory(app.catalog, history))
        ),
    },
  },
});

export type App = typeof app;

// Registered once: useAppNavigation() is then typed from these slots.
declare module "@usespice/navigation" {
  interface Register {
    app: App;
  }
}
```

```tsx
// src/app/root.tsx
import { Spice } from "@usespice/navigation";

import type { App } from "@/app/app";
import { Home } from "@/app/home";
import { Shell } from "@/app/shell";

export const Root = ({ app }: { readonly app: App }) => (
  <Spice.Root app={app} home={Home}>
    <Shell>
      <Spice.Workspace />
      <Spice.Slot name="page" />
    </Shell>
    <Spice.Overlay />
  </Spice.Root>
);
```

- `Spice.Root` renders `StoresProvider` when the app has `stores`, mirrors navigation state into React, and publishes what React committed back into a store named `navigation` (so devtools and stores see the screen that is actually shown).
- `Spice.Workspace` renders `home` (when the workspace has no `index` entrypoint; having both throws `HomeAndIndexError`) and the workspace slot. `Spice.Overlay` and `Spice.Slot name` render the others.
- Each screen gets an error boundary (`error.tsx`, or a default with Retry), a Suspense boundary (`loading.tsx`), and its ancestors' `layout.tsx`.
- Opens and history moves commit as transitions, with view transition types `spice:open`, `spice:replace`, `spice:close`, `spice:back`, `spice:forward`. Pass `transition={{ enter, exit, update }}` to a slot for `<ViewTransition>` classes.

### Render tracing and budgets

Views report how long they render and how long their `loading.tsx` shows. Pass a sink and budgets to `createSpiceApp`:

```ts
import { createStore } from "@usespice/core";
import { createSpiceApp } from "@usespice/navigation";
import { portSink } from "@usespice/navigation/tracing";
import { modules } from "virtual:spice/catalog";

const { port1 } = new MessageChannel();

export const app = createSpiceApp(modules, {
  navigation: {
    facts: createStore({}, { name: "facts" }),
    onEntrypointError: (error) => console.error(error),
  },
  // Or otlpSink({ endpoint }) for an OpenTelemetry collector, named after the app id.
  tracing: portSink(port1),
  // Milliseconds per budget id: `<slot>:<feature>[/<segments>]`, or `home`.
  budgets: { "workspace:notes": 16 },
});
```

A render or loading wait past its budget is flagged `overBudget` and measured on the performance timeline as `spice.over-budget:<budgetId>`. React reports renders only in development and profiling builds; loading waits, `view-dismissed` and `first-presented` (the first workspace view or home on screen) are reported in every build. Without a `tracing` option, a host can still collect traces by setting `globalThis[Symbol.for("spice.render-trace.session")] = { sampleRate: 1, port }` before the app loads; only then does the app load its sink module. With nothing listening, tracing costs nothing. Devtools show the events on the app target (`watchRenders`, `budgets`).

### Measuring tile presentation and RPCs

Give each app its own `createTileTraceSink` as its `tracing` option. It matches a focus change to the exact canonical link and view boundary, so a layout or another tab of the same entrypoint cannot finish the trace. A new tab needs a mount. An existing or kept tab can finish on an update or reveal when `tileActivations` is enabled (default false).

```ts
import { createTileTraceSink } from "@usespice/navigation/tracing";

export const tracing = createTileTraceSink({
  tileActivations: true,
  onTrace: ({ kind, startMs, presentedMs }) => {
    performance.measure(kind, { start: startMs, end: presentedMs });
  },
});
```

Each `TileTrace` reports `kind` (`"open"` or `"activate"`), `tilesetId`, `link`, `boundary`, `startMs`, `commitMs` and `presentedMs`. Presentation uses the next animation frame when available, otherwise the commit time. Supply `requestFrame` to use your own scheduler or `null` to use commit time. Pass `sink` to forward ordinary render events.

Pass a `createRpcMeasureTap` result to an RPC client's `measures` option. Call `start()` for each trace, `touch()` for non-RPC work that resets the quiet window, and `finish()` to flush early. Starting a new trace also flushes the previous one.

```ts
import { createRpcMeasureTap } from "@usespice/navigation/tracing";
import type { RpcTrace } from "@usespice/navigation/tracing";

export const measureCalls = (onTrace: (trace: RpcTrace) => void) =>
  createRpcMeasureTap({ quietMs: 200, onTrace });
```

The tap accepts an optional `clock`. It reports `active === false` and skips clock reads when idle. Each `RpcTrace` holds up to 64 completed calls in `rpc` and counts the excess in `dropped`. Only `edge`, `method`, `ok`, `failureCode`, `startMs` and `durationMs` are captured. RPCs never extend the quiet window. To ship tile and RPC spans alongside render spans in one OTLP batch, pass `otlp.recordTileTrace` and `otlp.recordRpcTrace` as the `onTrace` callbacks of an `otlpSink(...)`.

### Early host setup

Before importing React, a host can call `installRenderTraceHookStub(globalThis, sampleRate)` from `@usespice/navigation/tracing`. The first argument defaults to `globalThis` when passed `undefined`. The helper validates the rate in (0, 1], places a frozen `{ sampleRate }` at `RENDER_TRACE_SESSION`, and preserves any existing React DevTools hook. Otherwise it installs a fiber hook marked by `RENDER_TRACE_HOOK_STUB`, the symbol for `RENDER_TRACE_HOOK_STUB_KEY`. To supply a port or endpoint, replace the session record before creating the app. Set `sampled` on the new `RenderTraceSession` when the host already made the sampling decision. True traces the load, false skips it, and omitting the flag lets the session draw once.

## Surfaces

`workspace` and `overlay` always exist (both `single`). `declareSurfaces(kinds, options)` adds more:

- `single` holds one link; `stack` holds a list (`push`, `pop`).
- `retain: { slot: n }` keeps the last `n` screens mounted in hidden `<Activity>` so going back is instant (and their stores stop loading while hidden).
- `follow: { rhs: "workspace" }` gives a slot a per-key memory keyed by what another slot shows; `createSpiceApp` then needs `navigation.follow.rhs: (link) => key | null`.
- `covers: { overlay: ["workspace"] }` resets the covering slot when the covered one changes.
- `keep: { slot: { max, idleMs } }` keeps hidden tiles alive.
- `persist: { slot: false }` leaves a slot out of saved history.

## Navigating

```tsx
import { useAppNavigation } from "@usespice/navigation";

const BackButton = () => {
  const navigation = useAppNavigation();
  return (
    <button
      disabled={!navigation.canGoBack}
      onClick={() => void navigation.back()}
      type="button"
    >
      Back
    </button>
  );
};
```

`useAppNavigation()` returns the actions plus `workspace`, `overlay`, every declared slot, `pending`, `canGoBack`, `canGoForward` and `history`. A `single` slot is the `Link` it shows or `null`; a `stack` slot is a `readonly Link[]` (empty when nothing is open). `workspace` and `overlay` are typed that way out of the box; register the app (`declare module "@usespice/navigation" { interface Register { app: App } }`, as in `src/app/app.ts` above) to type the slots you declared. Narrow a link to one screen with `entry.is(link)`:

```tsx
import { useAppNavigation } from "@usespice/navigation";

import noteEntry from "@/features/notes/workspace/entrypoint";

export const OpenNoteId = () => {
  const { workspace } = useAppNavigation();
  return <span>{noteEntry.is(workspace) ? workspace.params.id : "none"}</span>;
};
```

Async actions resolve `"presented"` or `"dropped"` (a newer navigation won, a guard said no, or the screen was not available).

| Action | Effect |
| --- | --- |
| `open(link, { history?, disposition?, pane? })` | Offer the link to the host if configured. For a local open, check availability, resolve, load, ask leave guards and commit. `history: "replace"` rewrites the current entry. |
| `replace(link)` | `open` with `history: "replace"`. |
| `prepare(link)` | Warm a screen (code, loader, preload); returns a cancel. Preparing it again reuses the loaded value, and an open during the load shares it. A later open loads fresh data. |
| `invalidate(link)` | Drop a cached loader result. |
| `close(slot)`, `dismiss(slot)` | Back to the slot's idle screen; `dismiss` goes back instead when the screen was opened over another one. |
| `push(link)`, `pop(slot)` | Stack slots. |
| `back()`, `forward()`, `goTo(delta or key)` | History. At most 50 entries, never two equal ones in a row. |

Steps add up: a `back()`, `forward()` or `goTo(delta)` made while an earlier one is still loading counts from the entry that one is heading to, so two quick Backs go back two entries (the first resolves `"dropped"`). A step with no entry left changes nothing. `goTo(key)` does not count from anything, and the rest goes by the screen the user sees: `canGoBack` and `canGoForward` describe it, `dismiss` goes back at most one entry from it however often it is called, and an open cancels the pending step and lands after it.

Unavailable links never call `resolve`, even when a tab would join an existing tileset. A resolver that returns `external(url)` can only call `openExternal` while its ticket is current. A slot open checks availability again after loading and after any pending leave confirmation. Every step of an open re-checks a per-slot ticket, so a superseded open never commits. Redirects stop after `MAX_REDIRECT_HOPS` (5) with a `RedirectLimitError` reported to `onEntrypointError`.

## Opening links in a host window

An embedded app can send selected links to its parent window. Set `navigation.openInHost` on `createSpiceApp`, or `openInHost` on `createNavigationRuntime`. For example, a sidebar can ask the main window to open notes and keep settings local.

```ts
import type { Link } from "@usespice/navigation";

import noteEntry from "@/features/notes/workspace/entrypoint";

export const openInHost = (link: Link) => {
  if (!noteEntry.is(link) || window.parent === window) {
    return false;
  }
  window.parent.postMessage(
    { type: "open-note", id: link.params.id },
    window.location.origin
  );
  return true;
};
```

`open` and `replace` pass the result of `resolveLink` to the host before local availability checks. Return `true` synchronously to report `"presented"` without loading the destination or recording it in local history. The host decides which links it accepts, including links outside the local catalog. Return `false` to continue locally. A newer open still supersedes pending work on the same slot and any slots covering it.

Resolver and loader redirects from these opens offer their normalized targets to the host after catalog validation. Preparing a link, pushing a stack, restoring history and showing a tileset's own route stay local through redirects. This includes the URL at browser startup and Back to an entry from before the app connected.

A mounted tile that redirects out of its row asks its leave guards first. The host can then accept a known page even if it is unavailable locally. The source tabs still close on success. Closing the last tab of a visible row replaces the current history entry with the slot's idle screen.

## Leave guards

```tsx
import { useLeaveGuard } from "@usespice/navigation";

const Editor = ({ dirty }: { readonly dirty: boolean }) => {
  useLeaveGuard({
    active: dirty,
    confirm: async () => window.confirm("Discard your changes?"),
  });
  return <textarea />;
};
```

Guards are asked in order, only when a navigation would remove their screen, and only while visible. In a tileset that includes hiding the active tab (`activateTab` on another, `closeTab`); a tab that is already hidden is not asked when it closes. Any `false` drops the navigation; a newer navigation aborts a pending confirmation (its `signal`).

## Browser URLs

Desktop shells navigate without URLs; a web app wants real ones. `connectBrowserHistory` from `@usespice/navigation/browser` mirrors the runtime to `window.history`: the address names the workspace's screen, back and forward move through the app's history (leave guards included), the current URL opens at boot, and `<Link>` renders the URL as its `href`, so a modified click opens it in a new tab.

```ts file=src/app/urls.ts
// src/app/urls.ts
import type { Link } from "@usespice/navigation";

import noteEntry from "@/features/notes/workspace/entrypoint";

const NOTE_URL = /^\/notes\/(?<id>[^/?#]+)$/u;

export const toUrl = (link: Link): string | null =>
  noteEntry.is(link) ? `/notes/${encodeURIComponent(link.params.id)}` : null;

export const fromUrl = (url: string): Link | null => {
  const id = NOTE_URL.exec(url)?.groups?.id;
  return id === undefined
    ? null
    : noteEntry.link({ id: decodeURIComponent(id) });
};
```

```ts
// src/app/browser.ts: with the app above, minus its navigation.history
import { connectBrowserHistory } from "@usespice/navigation/browser";

import { app } from "@/app/app";
import { fromUrl, toUrl } from "@/app/urls";

export const disconnect = connectBrowserHistory(app.runtime, {
  fromUrl,
  toUrl,
});
```

- URLs are app-relative (`pathname + search + hash`). `{ slot }` names another slot; `{ home }` is the URL while that slot is empty (default `/`).
- A screen `toUrl` maps to `null` opens without touching the URL. Dialogs usually want that: open them from a `<button>` rather than a `<Link>`, and close them by stepping back (`canGoBack ? back() : close("overlay")`), since `close` records a new entry and browser Back would reopen the dialog. (`dismiss` steps back only when the dialog replaced another screen in its slot.) Steps add up, so run the close once, for example from the dialog's `close` event as the starter does, rather than from every press of a button.
- With browser history on, leave `navigation.history` (below) off: the browser keeps the history.

## History persistence

For multiple windows, call `createSpiceApp` once per root with the same module declarations and separate history providers. Each runtime retains its own links, loaders, guards and tile rows. Unmounting one root releases its views independently. If using browser history, also call that window's disconnect function.

`navigation.history` takes `load()` and `save(history)`. `encodeHistory(catalog, history)` gives versioned JSON; `decodeHistory(catalog, raw)` never throws: it re-validates every link against the current catalog and returns what survived plus typed `dropped` entries. Renaming a screen or changing its params schema just drops old entries.

When facts make a screen `unavailable`, its tabs close in every tileset, shown or not, and history drops its entries, so back never returns to it. Leave guards are not asked. At startup, unavailable tabs stay out of the visible rows but remain in the saved layout until facts change. That update restores tabs that are now available and removes any that are still unavailable. History only loads entries that can be shown. Set the facts your policies need before `load` resolves, or return `retained(reason)` while the answer is unknown.

## Tilesets: panes and tabs

A screen with `tileset: true` can open as a tab. A **tileset route** (`tileset: "route"` or `{ role: "route", ... }`, with a `tilesetId` param) is the screen that hosts panes of tabs. `open(link, { pane: "new" | "focused" | paneId, disposition: "side" })` places tabs; the tile actions (`split`, `openInPane`, `moveTab`, `movePane`, `swapPanes`, `resizeSplit`, `closePane`, `focusPane`, `activateTab`, `closeTab`, `pinTab`, `reopenClosedTab`, `createTileset`, ...) edit layouts, and `<Spice.Tile link active>` renders one tab with keep-alive. Layouts persist through `navigation.tilesets` with `encodeTileSet`/`parseTileSet`, which, like history, never throw.

Route options: `close` (`"neighbour"`, `"recent"`, `"row-recent"`: which tab activates after a close), `history` (`"location"`, `"tab"`, `{ tab: "shown" }`: whether tab focus creates history entries), `minPanes`, `maxRows`, `rows: "per-key"`, `reopen: { max }`, `reveal: "existing"`, `join`.

### Closing tabs and panes

`closeTab(paneId, index, { history?, remember?, successor? })` and `closePane(paneId, { history?, remember? })` rewrite focus in place by default. On a shown row with tab history, `history: "push"` records a new focus when it changes. Closing a background tab with unchanged focus adds nothing. `history: "replace"` updates the current entry. A retained empty pane can record an empty focus. Closing the entire route still replaces the entry. Reopen memory records accepted closes only and `remember: false` skips it.

`closeTabs(link)` closes every tab showing `link` in every tileset: emptied panes close, and a tileset left without tabs closes, taking its route out of the slot. Closing the focused pane focuses the pane beside it (with `close: "row-recent"`, the one focused before it). `createTileset` names a tileset `Split <n>` and `createTilesetAt` names it `Tileset <n>` unless given a `name`. `createTilesetAt` refuses a route with `minPanes` above 1, since one tab makes one pane.

### Redirects from mounted tiles

A tile loader can return or throw `redirect(target)` after the tile mounts. The source shows its loading fallback during the handoff. All mounted copies of the same source and target share one operation. If every affected route can host the target tab, the runtime confirms departure once and retargets all copies, including background rows and recorded focus.

For an incompatible target, the runtime confirms departure before opening the replacement. It removes source tabs only after success and rechecks row identity before writing. This open defaults to replacing history. Use `redirect(target, { history: "push" })` to request a push. A later navigation can supersede the open, and removing the last participant cancels pending work. A successful handoff invalidates the source loader.

The source error view can call `retry()` after a failure. Import these errors from `@usespice/navigation`.

| Error | Cause |
| --- | --- |
| `RedirectTargetUnavailableError` | The target is unknown or unavailable. |
| `RetargetDeclinedError` | A leave guard declined the change. |
| `RedirectTargetFailedError` | The replacement open failed. The source tab remains. |
| `RedirectLimitError` | A self redirect or more than `MAX_REDIRECT_HOPS` hops. |

The first three errors carry the target link as `target`. A limit error carries `hops`.

### Per-key rows

A route with `rows: "per-key"` gives a following slot one tileset per key of the slot it follows, for example a side panel with its own tabs per chat:

```ts
// src/features/panel/rhs/entrypoint.ts (the rhs slot follows the workspace)
import { defineEntrypoint } from "@usespice/navigation";
import { rpcObject, rpcOptional, rpcString } from "@usespice/rpc";

export default defineEntrypoint({
  params: rpcObject({ tilesetId: rpcOptional(rpcString()) }),
  tileset: { role: "route", rows: "per-key" },
});
```

- Opening a tab of that route (`open(page.link({ url }))`) puts it in the row of the key the slot follows right now (or of `{ key }`), creating the row on first use, and shows that row in the slot.
- Opening the route itself without a `tilesetId` shows the current key's row, creating an empty one.
- When the followed slot moves to another key, the following slot shows that key's row, or nothing.
- `rekey(slot, { from, to })` moves a row to its new key (a draft chat that became real keeps its panel). When `to` already has a row, `from`'s tabs join it and `from`'s row closes.
- A per-key row never closes by losing its tabs: it keeps one empty pane. `createTileset` does not make per-key rows; their keys do.
- The slot must follow another (`declareSurfaces({ rhs: "single" }, { follow: { rhs: "workspace" } })`), and a slot holds at most one per-key route.

## Transcript cards

A card renders one kind of transcript entry. `<feature>/cards/<entryKind>/<entryType>/card.ts` default-exports `defineTranscriptCard({ placeholderHeight, frame? })`, and its `view.tsx` default-exports a component of `TranscriptCardProps` (`{ entry }`). Discovery lists cards as `catalog.transcriptCards` and `catalog.transcriptCardsByProtocolKey["<entryKind>:<entryType>"]`. `transcriptCardSchema` makes discovery refuse cards for entry kinds or types the transcript does not have.

```tsx
// src/features/chat/transcript-row.tsx
import { useTranscriptCard } from "@usespice/navigation";
import type { TranscriptCardEntry } from "@usespice/navigation";

import { app } from "@/app/app";

const Card = ({
  card,
  entry,
}: {
  readonly card: TranscriptCardEntry;
  readonly entry: unknown;
}) => {
  const View = useTranscriptCard(card); // suspends until the view's chunk has loaded
  return <View entry={entry} />;
};

export const TranscriptRow = ({
  entry,
}: {
  readonly entry: { readonly kind: string; readonly type: string };
}) => {
  const card =
    app.catalog.transcriptCardsByProtocolKey[`${entry.kind}:${entry.type}`];
  return card === undefined ? null : <Card card={card} entry={entry} />;
};
```

`loadTranscriptCard(card)` gives the same component as a promise (preloading, or outside React). The entry is the app's data, so a card checks the shape it expects.

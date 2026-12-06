# @usespice/devtools

See what a running Spice app holds: every named store, resource, derived store, family, registry graph, rpc edge and navigation app, with live commits and values on demand. Two front ends share one protocol:

- **Panel**: a React UI with Stores, Graph, Values, Edges, Renders and App pages, mounted in the page as an overlay or opened as its own tab.
- **Agent bridge**: a local server and CLI so coding agents can list stores, read values, navigate and stream commits from a running app.

Everything is for development builds. Nothing here should ship to users.

## How it works

`@usespice/core` registers targets with `globalThis.__SPICE_DEVTOOLS_HOOK__` when one is installed, and does nothing otherwise. This package installs that hook, and a **collector** turns what registered into the panel protocol over a **channel** (in memory, BroadcastChannel, postMessage or WebSocket).

The collector costs nothing until a panel watches: no listeners, batching or serialization. Watching attaches non-demanding commit listeners (`holdCommits`), so devtools never keep a store observed, never put a derived store into eager mode, and never recompute a stale derived store to show it. Commits are batched per task.

## Setup

Install the hook before the app creates any store, so devtools see everything. Make it the first import of your entry:

```ts
import "@usespice/devtools/install";
```

Without it, the collector installs the hook when it starts, and the panel warns that earlier stores are missing.

### Overlay (in the page)

```ts
import "@usespice/devtools/install";
import { mountDevtoolsOverlay } from "@usespice/devtools/panel";

if (import.meta.env.DEV) {
  const { collector } = mountDevtoolsOverlay();
  // Optional: publish timings for the Measure toggle.
  createStores(declarations, ports, { measures: collector.measures });
}
```

Both mounts take `theme: "document" | "system" | "light" | "dark"`. The default, `document`, follows the app: it matches `<html data-theme="light">` or `"dark"`, follows changes to that attribute as they happen, and follows the OS while the attribute is absent (or holds another value). So an app that keeps its theme on `data-theme`, as the starter does, needs no option. `system` follows the OS only; `light` and `dark` force one. A launcher pill sits at the bottom right; Alt+Shift+D toggles a resizable bottom drawer. The overlay renders in a shadow root, so its styles and the app's never mix. It only watches while open. A modal `<dialog>` makes the rest of the page inert, so while one is open the overlay moves into it and stays usable, then moves back when it closes. While the drawer is open, `<html>` carries its height in `--spice-devtools-inset-bottom` (unset when closed), so a full-height layout can end above it: `height: calc(100dvh - var(--spice-devtools-inset-bottom, 0px))`.

### Standalone tab (BroadcastChannel)

In the app:

```ts
import { broadcastChannel, startCollector } from "@usespice/devtools";

startCollector({ channel: broadcastChannel("process") });
```

Then serve a same-origin page for the panel:

```html
<div id="panel" style="height: 100vh"></div>
<script type="module">
  import { mountDevtoolsPanel } from "@usespice/devtools/panel";
  mountDevtoolsPanel(document.getElementById("panel"));
</script>
```

The panel keeps asking until an app answers and reattaches when the app reloads. For an iframe or opener window, use `windowChannel(target, side, origin)` instead; any MessagePort-like object works with `portChannel`.

### Agent bridge

The Vite plugin runs a bridge next to the dev server and tells the page where it is:

```ts
// vite.config.ts
import { spiceDevtools } from "@usespice/devtools/vite";

export default defineConfig({ plugins: [react(), spiceDevtools()] });
```

```ts
// app entry
import { connectBridge } from "@usespice/devtools";

connectBridge(); // null when no bridge was configured
```

The agent bridge (`./bridge`, the `spice-devtools` CLI and the Vite plugin's bridge) needs Bun at runtime, on `PATH` (Vite itself can run on Node). The panel and collector do not. Without Vite, run `spice-devtools serve` and pass the printed endpoint to `connectBridge({ endpoint: { url, token } })`.

Agents then use the CLI from the project root:

```sh
spice-devtools pages
spice-devtools stores 'todo*'
spice-devtools read todos
spice-devtools navigate playground overlay:overlay:settings
spice-devtools watch 'cart*' 'todos'   # NDJSON commit events until interrupted
```

Add `--page ID` when several pages are connected, and `--state-dir` when the bridge was started elsewhere. A page leaves the bridge when it unloads or goes into the back/forward cache, and rejoins if it is shown again, so only live pages are listed.

**Security.** Pages connect to `ws://127.0.0.1:<port>/page?token=…` from a localhost origin (or one `allowOrigin` accepts). Agents connect to a unix socket (mode 600) and must send the token first. The discovery file `node_modules/.cache/spice-devtools/agent.json` (mode 600) holds the socket path and token; it is removed when the bridge stops. Each bridge generates a new token.

## Protocols

**Panel protocol (v5)**, collector to panel: `hello`, `label` (the page navigated; the default label is its URL), `snapshot`, `snapshot-patch`, `store-commits`, `store-value` (encoded, budget-capped, `truncated` flag), `store-missing`, `measures`, `renders` (an app's render events, batched per task), `navigate-result`. Panel to collector: `connect`, `watch { watching, measuring }`, `refresh`, `read-store`, `navigate`. Types are in `src/protocol.ts`.

Values are encoded to plain JSON: what JSON cannot express becomes a tagged node such as `{ "~spice": "map", entries }`, `date`, `set`, `instance`, `cycle`, `unreadable` or `truncated`. An object that owns a `~spice` key is itself wrapped, so values cannot forge tags.

**Agent protocol (v2)** is NDJSON over the unix socket:

```text
agent  -> {"hello":"spice-devtools-agent","protocol":2,"token":"…","stores":["cart*"]}
bridge -> {"hello":"spice-devtools","protocol":2,"pages":[…]}
agent  -> {"id":1,"channel":"read-store","payload":{"name":"cart"}}
bridge -> {"id":1,"ok":true,"result":{…}}
bridge -> {"event":"store-commits","page":"page-1","commits":[…]}
bridge -> {"event":"spice-devtools:gap","dropped":12}
```

Channels: `pages`, `snapshot`, `stores { glob? }`, `read-store { name }`, `navigate { app, location }`, `subscribe { stores }`. The bridge watches pages only while an agent is connected. A slow agent loses events instead of growing the bridge's memory, and then gets a gap event saying how many it lost.

## Edges and apps

`@usespice/rpc` and `@usespice/navigation` register these with the hook themselves (the types are `RpcEdgeTarget` and `AppTarget` in `@usespice/core`). The collector checks every target's shape, because rpc registers without depending on core:

```ts
{ kind: "rpc-edge", name, role: "serve" | "bridge", methods: string[] }
{ kind: "app", name, currentLocation(), entrypoints?(), openLocation?(location), watchLocation?(listener),
  budgets?(), watchRenders?(listener) }
```

- **Edges** appears once an edge registers. An app in one realm that serves and bridges the same edge shows it as one row with both sides.
- **App** appears once an app registers. A navigation runtime's location shows as its slots, history position and cause; any other app's as a value tree. Clicking an entrypoint fills in its location text (`<slot>:<entrypoint id>`), and an open that navigation drops or cannot parse is reported as a failure.

## Renders

The **Renders** page appears once an app offers `watchRenders` (every `@usespice/navigation` runtime does). It shows the app's render tracing, so pass `budgets` to the runtime (the third argument of `createNavigationRuntime`, or `createSpiceApp`'s option) to see overruns:

- One row per view boundary: an entrypoint's view, its layout (`layout:<id>`), a tile tab (`<id>#<location>`) or `home`. Renders and loading fallbacks each show a count, average and max. A max turns red once any of them went over budget, and a badge says how many did.
- A view whose loading fallback is up says `loading`. A view that unmounted or was hidden is dimmed until it renders again.
- **Latest over budget** lists the 50 newest overruns: when (on the app's clock), which view, the render phase or `fallback`, how long it took against its budget, and its location.
- **First view in** shows how long the app took to commit its first workspace view, when a panel was already watching at boot.
- The page is live while the panel watches and costs nothing otherwise: the collector taps `watchRenders` only while watching, and one tap serves every panel. Pausing stops it; **Clear** forgets what was collected.
- React reports render timings in development and profiling builds only. Fallback timings come from navigation itself, so production builds still have them.

## Known limits

- A plain store's "last commit" is only known for commits made while a panel was watching.
- A stale derived store shows no version: reading it would recompute it.
- Subscriber counts change without a commit, so a watching panel asks for a fresh snapshot every two seconds.
- A target whose watch throws is left unwatched and named in a warning; the rest of the panel keeps working.
- Devtools subtract their own commit listener from a store's subscribers, but not an app's `watchLocation`: when that holds a store's commits, the store shows one extra subscriber while a panel watches (one, however many panels are open).

## Development

`bun run dev` in this package starts a playground (`dev/index.html`, with `?open` to open the overlay and `?theme=light|dark`) and a standalone panel (`dev/panel.html`), with the bridge running. The playground uses a real navigation runtime and a real rpc edge over the in-memory transport. Its views feed the Renders page: "all todos" renders past its 4ms budget, and "reload todo" re-runs the todo loader behind a loading fallback (300ms budget, sometimes over).

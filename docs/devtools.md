# Devtools

`@usespice/devtools` shows what a running Spice app holds: every named store, resource, derived store, family, registry graph, RPC edge and navigation app, with live commits and values on demand. There are two front ends on one protocol:

- **The panel**: Stores, Graph, Values, Edges, Renders and App pages, as an overlay in your page or as its own tab.
- **The agent bridge**: a local server and the `spice-devtools` CLI, so coding agents can list stores, read values, navigate and stream commits from the running app.

Devtools are for development builds. They cost nothing until a panel or agent watches, and watching never creates demand: a store devtools look at does not start loading.

## Setup with Vite

```ts
// vite.config.ts
import { spiceDevtools } from "@usespice/devtools/vite";
import { spice } from "@usespice/navigation/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [react(), spice(), spiceDevtools()] });
```

```ts
// src/main.tsx: install the hook before any store exists, then start the app.
import type { Measures } from "@usespice/core";

const startDevtools = async (): Promise<Measures> => {
  await import("@usespice/devtools/install");
  const { connectBridge } = await import("@usespice/devtools");
  const { mountDevtoolsOverlay } = await import("@usespice/devtools/panel");
  const { collector } = mountDevtoolsOverlay();
  connectBridge();
  return collector.measures;
};

const start = async () => {
  const measures = import.meta.env.DEV ? await startDevtools() : undefined;
  const { boot } = await import("@/app/boot");
  boot(measures === undefined ? {} : { measures });
};

void start();
```

- `@usespice/devtools/install` must run before the first store is created, or the panel warns that earlier stores are missing.
- The overlay is a launcher pill at the bottom right; Alt+Shift+D toggles a resizable drawer. It renders in a shadow root and follows the app's theme: it mirrors `<html data-theme="light" | "dark">` live and follows the OS while that attribute is absent, so an app that keeps its theme there (the starter does) needs no option. Pass `theme: "system" | "light" | "dark"` to override. Its header shows the page's current URL as the app navigates, and it stays usable over a modal `<dialog>` (it moves into the dialog while it is open).
- While the drawer is open, `<html>` carries its height in the `--spice-devtools-inset-bottom` custom property (unset when closed). The drawer sits over the page, so a full-height layout that should stay reachable above it subtracts that: the starter's shell is `height: calc(100dvh - var(--spice-devtools-inset-bottom, 0px))`.
- The collector's `measures` time publishes and RPC calls; the starter hands them to `createStores(declarations, ports, { measures })` through `boot`.
- `connectBridge()` returns `null` when no bridge is configured, so it is safe to call in every dev build.

The bridge needs Bun on `PATH` (Vite itself may run on Node). Without Vite, run `spice-devtools serve` and pass the printed endpoint to `connectBridge({ endpoint: { url, token } })`.

## Standalone panel

```ts
import { broadcastChannel, startCollector } from "@usespice/devtools";

startCollector({ channel: broadcastChannel("process") });
```

Then serve a same-origin page with `mountDevtoolsPanel(element)` from `@usespice/devtools/panel`. For an iframe or opener window use `windowChannel(target, side, origin)`; any MessagePort-like object works with `portChannel`.

## The agent CLI

Run from the app's root while `bun run dev` is up:

```sh
spice-devtools pages                       # connected pages
spice-devtools stores 'notes*'             # store rows: name, family, version, last commit, status, subscribers
spice-devtools read notes.list             # a store's current value as JSON
spice-devtools snapshot                    # everything the panel sees
spice-devtools navigate app 'workspace:view:notes?{"id":"n1"}'
spice-devtools watch 'notes*'              # NDJSON commit events until interrupted
```

Add `--page ID` when several pages are connected (two tabs, a reload in progress), and `--state-dir DIR` when the bridge was started somewhere else.

Values are JSON with tagged nodes for what JSON cannot express (`{ "~spice": "map", "entries": [...] }`, `date`, `set`, `instance`, `cycle`, `truncated`). Large values are truncated to a budget.

Security: pages connect to `ws://127.0.0.1:<port>` with a per-bridge token, from a localhost origin. Agents connect to a unix socket (mode 600) whose path and token are in `node_modules/.cache/spice-devtools/agent.json` (mode 600), removed when the bridge stops.

## What shows up

- Stores with a `name`, derived stores (with dependencies and recompute counts), resources (with status), families (with members), and registries (as a dependency graph).
- RPC edges and navigation apps register themselves; the Edges page lists every served and bridged edge, the App page shows slots, pending opens, history and the entrypoint catalog (and can navigate), and the Renders page shows per-boundary render and loading fallback timings against your `budgets`.

Name everything you want to see. Unnamed stores are invisible.

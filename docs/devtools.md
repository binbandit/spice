# Devtools

`@orni/devtools` shows what a running Orni app holds: every named store, resource, derived store, family, registry graph, RPC edge and navigation app, with live commits and values on demand. There are two front ends on one protocol:

- **The panel**: Stores, Graph, Values and App pages, as an overlay in your page or as its own tab.
- **The agent bridge**: a local server and the `orni-devtools` CLI, so coding agents can list stores, read values, navigate and stream commits from the running app.

Devtools are for development builds. They cost nothing until a panel or agent watches, and watching never creates demand: a store devtools look at does not start loading.

## Setup with Vite

```ts
// vite.config.ts
import { orniDevtools } from "@orni/devtools/vite";
import { orni } from "@orni/navigation/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [react(), orni(), orniDevtools()] });
```

```ts
// src/main.tsx: install the hook before any store exists, then start the app.
import type { Measures } from "@orni/core";

const startDevtools = async (): Promise<Measures> => {
  await import("@orni/devtools/install");
  const { connectBridge } = await import("@orni/devtools");
  const { mountDevtoolsOverlay } = await import("@orni/devtools/panel");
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

- `@orni/devtools/install` must run before the first store is created, or the panel warns that earlier stores are missing.
- The overlay is a launcher pill at the bottom right; Alt+Shift+D toggles a resizable drawer. It renders in a shadow root and follows the app's theme: it mirrors `<html data-theme="light" | "dark">` live and follows the OS while that attribute is absent, so an app that keeps its theme there (the starter does) needs no option. Pass `theme: "system" | "light" | "dark"` to override.
- The collector's `measures` time publishes and RPC calls; the starter hands them to `createStores(declarations, ports, { measures })` through `boot`.
- `connectBridge()` returns `null` when no bridge is configured, so it is safe to call in every dev build.

The bridge needs Bun on `PATH` (Vite itself may run on Node). Without Vite, run `orni-devtools serve` and pass the printed endpoint to `connectBridge({ endpoint: { url, token } })`.

## Standalone panel

```ts
import { broadcastChannel, startCollector } from "@orni/devtools";

startCollector({ channel: broadcastChannel("process") });
```

Then serve a same-origin page with `mountDevtoolsPanel(element)` from `@orni/devtools/panel`. For an iframe or opener window use `windowChannel(target, side, origin)`; any MessagePort-like object works with `portChannel`.

## The agent CLI

Run from the app's root while `bun run dev` is up:

```sh
orni-devtools pages                       # connected pages
orni-devtools stores 'notes*'             # store rows: name, family, version, last commit, status, subscribers
orni-devtools read notes.list             # a store's current value as JSON
orni-devtools snapshot                    # everything the panel sees
orni-devtools navigate app 'workspace:view:notes?{"id":"n1"}'
orni-devtools watch 'notes*'              # NDJSON commit events until interrupted
```

Add `--page ID` when several pages are connected (two tabs, a reload in progress), and `--state-dir DIR` when the bridge was started somewhere else.

Values are JSON with tagged nodes for what JSON cannot express (`{ "~orni": "map", "entries": [...] }`, `date`, `set`, `instance`, `cycle`, `truncated`). Large values are truncated to a budget.

Security: pages connect to `ws://127.0.0.1:<port>` with a per-bridge token, from a localhost origin. Agents connect to a unix socket (mode 600) whose path and token are in `node_modules/.cache/orni-devtools/agent.json` (mode 600), removed when the bridge stops.

## What shows up

- Stores with a `name`, derived stores (with dependencies and recompute counts), resources (with status), families (with members), and registries (as a dependency graph).
- RPC edges and navigation apps register themselves; the App page shows slots, pending opens, history and the entrypoint catalog, and can navigate.

Name everything you want to see. Unnamed stores are invisible.

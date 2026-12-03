# create-orni-app

```sh
bun create orni-app my-app
cd my-app
bun install
bun run dev
```

Generates a Vite + React 19 app on Orni: two features with screens, a store family and a resource, a backend served from a web worker over the MessagePort transport, the devtools overlay and agent bridge in development, tests, and an `AGENTS.md` that tells coding agents how to build features in it.

`--local <orni checkout>` depends on that checkout's packed release (`bun run build && bun run release:verify` there first) instead of published versions.

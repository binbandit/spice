# Spice app

A notes app on Spice: a sidebar list (a resource store), a note editor (a family member), a settings sheet (an overlay screen), and a backend served from a web worker over a typed edge.

The backend keeps notes in memory, so a reload starts again from the two sample notes. That is on purpose: persistence is yours to choose (IndexedDB, SQLite, a server), and it goes in `src/backend/notes.ts` without touching the UI. The theme is the one thing saved, in local storage.

```sh
bun install
bun run dev      # http://localhost:5173, devtools with Alt+Shift+D
bun run check    # types, lint, tests
```

Where things go is in [AGENTS.md](AGENTS.md); it is written for coding agents and works for people too.

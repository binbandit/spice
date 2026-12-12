# Working on Spice

This file is for agents and people changing the Spice repository itself. To build an app on Spice, read `docs/agents/building-an-app.md` or install `skills/spice`.

## Repo map

| Path | What lives there |
| --- | --- |
| `packages/core` | `@usespice/core`: stores, commits, derived stores, resources, families, the registry, the devtools hook. No React, no DOM. |
| `packages/react` | `@usespice/react`: the React 19 binding and hooks. |
| `packages/rpc` | `@usespice/rpc`: edge declarations, client, server, validators. Ships no transport. |
| `packages/navigation` | `@usespice/navigation`: entrypoints, catalog, runtime, tilesets, history, `createSpiceApp`, `Spice.*`, the `spice()` Vite plugin. |
| `packages/deep-links` | `@usespice/deep-links`: URL grammar and main-process intake. |
| `packages/scheduling` | `@usespice/scheduling`: named timing policies and the clock seam. |
| `packages/devtools` | `@usespice/devtools`: collector, panel, overlay, agent bridge, `spice-devtools` CLI. `bun run dev` here starts a playground. |
| `packages/transport-*` | `frames` (the shared frame protocol), `memory`, `message-port`, `tauri`. |
| `packages/create-spice-app` | `bun create spice-app`; copies `templates/app`. |
| `crates/` | Cargo workspace: `spice-edge` (serve edges in Rust) and `spice-edge-tauri` (the Tauri 2 plugin). |
| `conformance/` | The behavioral contract every package is held to. Read `conformance/README.md` before changing behavior. |
| `templates/app` | The starter app `create-spice-app` generates. |
| `docs/`, `llms.txt`, `skills/spice` | Public docs, the agent index, and the installable agent skill. |
| `scripts/release` | Build, pack, verify and publish the packages. |

## Commands

Run from the repo root unless noted.

| Command | What it does |
| --- | --- |
| `bun install` | Install the workspace. |
| `bun run test:conformance` | The conformance suite against the workspace packages. This is the main test run. |
| `bun run test:transports` | The RPC conformance suite over every real transport (memory, MessagePort, Tauri with a fake core). |
| `bun test packages` | Package-local tests (codecs, bridge, CLI, transports). |
| `bunx tsc -b` | Type-check every package, `conformance/` and `scripts/` (project references). |
| `bun run check` / `bun run fix` | Format and lint check / auto-fix (Oxfmt + Oxlint). |
| `bun run release:check` | Build every package into `.release/`, pack it, prove a consumer can install, type-check and import it, then generate the starter from the tarballs, check and build it, and type-check every doc sample in it. |
| `cd crates && cargo fmt --all --check && cargo clippy --all-targets --workspace -- -D warnings && cargo test --workspace` | Rust checks. `spice-edge` runs the golden frame fixtures from `packages/transport-frames/fixtures`. |
| `bun run release:starter` | Just the starter and doc-sample step (after `bun run build && bun run release:verify`). The template cannot be checked in place: the packages export their sources, which use their own `@/` aliases. |

CI runs type-check, lint, `test:conformance`, `test:transports`, package tests and `release:check` on Linux and macOS (`release:check` on Linux only), plus the Rust checks. Keep all of it green; fix flaky tests when you see them, even when they are not yours.

Releases are tags: pushing `v<version>` runs CI on that commit and publishes every package at that version to npm through trusted publishing (`.github/workflows/release.yml`, `scripts/release/README.md`). Never publish from a laptop.

## Conventions

- **Conformance is the contract.** Behavior changes start with a test in `conformance/` that describes the behavior through the public API. Do not change a conformance expectation to make an implementation pass.
- **One brand constants module per package** (`src/brand.ts`). Every string that carries the library's name (globals, channel prefixes, symbol descriptions, the CLI name, schema vendors) derives from it. Never hard-code `spice` elsewhere. The npm scope is the one exception: it is `@usespice`, because `@spice` belongs to someone else.
- **`@/` imports** inside a package (`"@/store/store"`), never `../`. Each package exports only from `src/index.ts` (and the subpaths in its `exports`). The one exception is code Vite loads without tsconfig paths (`packages/devtools/src/vite`), which uses relative imports and says why.
- **One class per file**, error classes included (a lint rule).
- **Packages run from source.** `exports` point at `src/*.ts`; never build in place. Publishable output comes only from `bun run build`.
- **Zero cost when unobserved.** Devtools registration, stack capture and measures do nothing without the hook.
- **Docs move with the code.** When an export, option or behavior changes, update the package README, `docs/`, the skill (`skills/spice/SKILL.md`) and the starter in the same change. Every `ts`/`tsx` sample in the README, `docs/` and the skill is type-checked inside a generated starter (`bun run release:starter`; see `scripts/release/README.md` for the `file=` and `fragment` markers).
- **Commits** are small conventional commits scoped to a package: `fix(core): ...`, `feat(navigation): ...`, `docs: ...`, `test(conformance): ...`. No co-author lines.

## Linting and formatting

Formatting and linting run directly on **Oxfmt** (`oxfmt.config.ts`) and **Oxlint** (`oxlint.config.ts`):

- **Check**: `bun run check` (`oxfmt --check && oxlint --deny-warnings --report-unused-disable-directives`)
- **Fix**: `bun run fix` (`oxfmt && oxlint --fix`)

### Code guidelines

- **Type safety**: Never use `any`; prefer `unknown`, type narrowing, and inferred types.
- **Clarity**: Prefer `const`, arrow functions, `for...of`, early returns, braces on every `if`, and descriptive names over magic numbers.
- **Async**: Always `await` promises, handle failures explicitly, and avoid async Promise executors.
- **React 19**: Use function components, call hooks unconditionally at the top level, pass `ref` as a prop instead of `forwardRef`, and prefer semantic HTML (`<button>`, `<nav>`, `<label>`) over clickable `<div>` elements.
- **Errors**: Throw `Error` objects with clear messages; keep `console.log` out of library code (`console.warn` / `console.error` only where deliberate).
- **Tests**: Put assertions inside `test()`/`it()`, use `async`/`await`, and never commit `.only` or `.skip`.
- **Comments**: Never leave `TODO`/`FIXME` comments in new code, and avoid stale `oxlint-disable` directives (`--report-unused-disable-directives` fails CI on unused ones).

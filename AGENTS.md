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
| `bun run test:ours` | The conformance suite against our packages. This is the main test run. |
| `bun run test:oracle` | The same suite against the reference implementation. Needs a local reference bundle that CI does not have; see `conformance/README.md`. A test that passes here and fails in `test:ours` is our bug; one that fails here is a spec bug. |
| `bun run test:transports` | The RPC conformance suite over every real transport (memory, MessagePort, Tauri with a fake core). |
| `bun test packages` | Package-local tests (codecs, bridge, CLI, transports). |
| `bunx tsc -b` | Type-check every package, `conformance/` and `scripts/` (project references). |
| `bunx ultracite check` / `bunx ultracite fix` | Lint and format (Oxlint + Oxfmt). |
| `bun run release:check` | Build every package into `.release/`, pack it, prove a consumer can install, type-check and import it, then generate the starter from the tarballs, check and build it, and type-check every doc sample in it. |
| `cd crates && cargo fmt --all --check && cargo clippy --all-targets --workspace -- -D warnings && cargo test --workspace` | Rust checks. `spice-edge` runs the golden frame fixtures from `packages/transport-frames/fixtures`. |
| `bun run release:starter` | Just the starter and doc-sample step (after `bun run build && bun run release:verify`). The template cannot be checked in place: the packages export their sources, which use their own `@/` aliases. |

CI runs type-check, lint, `test:ours`, `test:transports`, package tests and `release:check` on Linux and macOS (`release:check` on Linux only), plus the Rust checks. Keep all of it green; fix flaky tests when you see them, even when they are not yours.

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
- Public docs present Spice on its own terms; contributor notes about how conformance was established stay in `conformance/README.md`.

## Ultracite code standards

This project uses **Ultracite**, a zero-config preset that enforces strict code quality standards through automated formatting and linting.

### Quick Reference

- **Format code**: `bunx ultracite fix`
- **Check for issues**: `bunx ultracite check`
- **Diagnose setup**: `bunx ultracite doctor`

Oxlint + Oxfmt (the underlying engine) provides robust linting and formatting. Most issues are automatically fixable.

---

### Core Principles

Write code that is **accessible, performant, type-safe, and maintainable**. Focus on clarity and explicit intent over brevity.

#### Type Safety & Explicitness

- Use explicit types for function parameters and return values when they enhance clarity
- Prefer `unknown` over `any` when the type is genuinely unknown
- Use const assertions (`as const`) for immutable values and literal types
- Leverage TypeScript's type narrowing instead of type assertions
- Use meaningful variable names instead of magic numbers - extract constants with descriptive names

#### Modern JavaScript/TypeScript

- Write functions as arrow functions assigned to `const`, and define them above where they're used
- Prefer `for...of` loops over `.forEach()` and indexed `for` loops
- Use optional chaining (`?.`) and nullish coalescing (`??`) for safer property access
- Prefer template literals over string concatenation
- Use destructuring for object and array assignments
- Use `const` by default, `let` only when reassignment is needed, never `var`

#### Async & Promises

- Always `await` promises in async functions - don't forget to use the return value
- Use `async/await` syntax instead of promise chains for better readability
- Handle errors appropriately in async code with try-catch blocks
- Don't use async functions as Promise executors

#### React & JSX

- Use function components over class components
- Call hooks at the top level only, never conditionally
- When a hook dependency rule fires, first check whether the effect is needed, and whether adding the dependency changes when it runs
- Use the `key` prop for elements in iterables (prefer unique IDs over array indices)
- Nest children between opening and closing tags instead of passing as props
- Don't define components inside other components
- In JSX, work out a multi-way condition in a variable or helper above the `return`, not in a chain of ternaries

#### Accessibility

- Use semantic HTML first; add ARIA only when no native element fits
- Provide meaningful alt text for images
- Use proper heading hierarchy
- Add labels for form inputs
- Make anything clickable a `<button>` or a link, so it works from the keyboard; don't add key handlers to a `<div>`
- Use semantic elements (`<button>`, `<nav>`, etc.) instead of divs with roles

#### Error Handling & Debugging

- Remove `console.log`, `debugger`, and `alert` statements from production code
- Throw `Error` objects with descriptive messages, not strings or other values
- Use `try-catch` blocks meaningfully - don't catch errors just to rethrow them
- Prefer early returns over nested conditionals for error cases

#### Code Organization

- Keep functions focused and under reasonable cognitive complexity limits
- Extract complex conditions into well-named boolean variables
- Use early returns to reduce nesting, and put braces around every `if` body, including a one-line guard
- Use a single ternary for a choice between two values. For three or more outcomes, use early returns or a lookup; never nest ternaries
- Group related code together and separate concerns
- Avoid import cycles; move shared code into a module both sides import
- Don't leave TODO or FIXME comments in new code. For an existing one, do the task, delete it if it's done, or leave it; never reword it to get past the linter

#### Security

- Add `rel="noopener noreferrer"` when using `target="_blank"` on links
- Avoid `dangerouslySetInnerHTML` unless absolutely necessary
- Don't use `eval()` or assign directly to `document.cookie`
- Validate and sanitize user input

#### Performance

- Avoid spread syntax in accumulators within loops
- Use top-level regex literals instead of creating them in loops, unless the regex has the `g` or `y` flag (a shared one keeps its position between calls)
- Avoid barrel files (index files that only re-export other modules) inside an app; a package's entry point is fine
- Use proper image components (e.g., Next.js `<Image>`) over `<img>` tags

#### Framework-Specific Guidance

**Next.js:**

- Use Next.js `<Image>` component for images
- Use `next/head` or App Router metadata API for head elements
- Use Server Components for async data fetching instead of async Client Components

**React 19+:**

- Use ref as a prop instead of `React.forwardRef`

**Solid/Svelte/Vue/Qwik:**

- Use `class` and `for` attributes (not `className` or `htmlFor`)

---

### Testing

- Write assertions inside `it()` or `test()` blocks
- Avoid done callbacks in async tests - use async/await instead
- Don't use `.only` or `.skip` in committed code
- Keep test suites reasonably flat - avoid excessive `describe` nesting

### When Oxlint + Oxfmt Can't Help

Oxlint + Oxfmt will catch most mechanical issues automatically. Focus your attention on:

1. **Business logic correctness** - Oxlint + Oxfmt can't validate your algorithms
2. **Meaningful naming** - Use descriptive names for functions, variables, and types
3. **Architecture decisions** - Component structure, data flow, and API design
4. **Edge cases** - Handle boundary conditions and error states
5. **User experience** - Accessibility, performance, and usability considerations
6. **Documentation** - Add comments for complex logic, but prefer self-documenting code

---

Most formatting and common issues are automatically fixed by Oxlint + Oxfmt. Run `bunx ultracite fix` before committing to ensure compliance.

# Release scripts

```sh
bun run build            # every package -> .release/packages/<folder> (ESM + bundled .d.ts + publish manifest)
bun run release:verify   # pack each one, lint it, and prove a consumer can install, type-check and import it
bun run release:starter  # generate an app with create-spice-app, check and build it, type-check the docs' samples
bun run release:check    # all three
bun run release:publish  # publish every packed package to npm (the release workflow runs this)
```

`.release/` is gitignored. Packages are never built or packed in place: their `exports` keep pointing at `./src/*.ts`, so Bun, Vite and `tsc -b` keep running sources with no build step, and `tsc -b`'s declaration output in `packages/*/dist` never meets the published files.

## Build (`build.ts`)

[tsdown](https://tsdown.dev) builds each package (Rolldown for JS, `rolldown-plugin-dts` for declarations):

- **ESM only**, `platform: "neutral"`, not minified, no source maps (the sources are not published).
- **`@/` aliases resolved** through the package's own `tsconfig.json`; **every other import stays external** (npm packages, `node:` builtins, `bun`). A library ships imports of its dependencies, never copies.
- **Declarations bundled** per entry, with shared chunks. TypeScript 7.0 has no declaration-emit API, so the plugin runs the `tsgo` CLI and prints a deprecation warning; upgrading to TypeScript 7.1 switches it to the API and the warning goes away.

Why tsdown: it is the maintained successor of tsup on the same Rolldown stack the repo's Vite 8 uses, it is the only bundler here that resolves path aliases in both JS and declarations, and it supports TypeScript 7. `tsc` alone leaves `@/` in its output and cannot bundle declarations; `bun build` emits no declarations; tsup is in maintenance.

What a package builds and publishes comes from its `package.json` by convention (`workspace.ts`), so there is no per-package release config:

| In the repo | Published |
| --- | --- |
| `exports` target `./src/<path>.ts(x)` | `{ "types": "./dist/<path>.d.ts", "default": "./dist/<path>.js" }` |
| `exports` target under `./src/testing/` | left out (test helpers that import `bun:test`) |
| any other `exports` target (`./fixtures/*`) | kept, and its folder shipped |
| `bin` target in `src` | `./dist/<path>.js` (shebang kept, executable) |
| `version` | `RELEASE_VERSION` when set (the release workflow sets it from its tag), else `version` |
| `private: true` | dropped (source manifests stay private, so only the built one can reach npm) |
| `workspace:*` / `workspace:^` | the sibling's exact version / `^version` (packages release in lockstep) |
| `files` | `files` if set, else `dist` plus the data folders |
| `scripts`, `devDependencies` | dropped |
| `publishConfig.exports` / `.bin` | used instead of the derived ones, when a package states them |
| `bundledDirs: { "<to>": "<from>" }` | `<from>` (relative to the package) copied to `<to>` and published; `create-spice-app` ships `templates/app` as `template` this way |

The package's `README.md` and `LICENSE` (or the repository's) are copied next to the build.

## Verify (`verify.ts`)

For each built package:

1. **Imports**: every bare import in `dist` (JS and declarations) is declared in `dependencies`, `peerDependencies` or `optionalDependencies` (`node:*` and `bun` are allowed), and no JS refers to a relative `.ts` path (sources are not published).
2. **publint** (strict) on the staged package.
3. **`bun pm pack`** into `.release/tarballs`. Every staged file must be in the tarball: packers leave some out without saying so (Bun drops `bunfig.toml`, npm drops `.gitignore`), so the starter template ships those as `_bunfig.toml` and `_gitignore`, and `create-spice-app` renames them. Then **arethetypeswrong** on the tarball with the ESM-only profile (CommonJS resolutions ignored).

Then one consumer in `.release/consumer` installs every tarball (inter-package dependencies overridden to the tarballs, peers and their `@types` from the root's ranges), and:

4. **type-checks** a file importing every entry, twice (`module: nodenext` and `bundler`), with `skipLibCheck: false`, so the published declarations themselves are checked;
5. **imports every entry at runtime** under Node; an entry that needs Bun (it imports `bun`) is retried under Bun and noted.

Any problem exits 1 with the package and the reason.

## Starter (`starter.ts`)

Proves `bun create spice-app` gives a working app, against the packages as they would publish:

1. `create-spice-app`, unpacked from its tarball (what npm gets, not the staged folder), generates an app in a temporary directory with `--local <repo>`, which points every `@usespice/*` dependency at its tarball in `.release/tarballs` (tarballs, not folders, so the app gets one copy of `@usespice/core`).
2. In the app: `bun install`, `bun run check` (tsc, Ultracite, `bun test`) and `bun run build`.
3. **Doc samples** (`snippets.ts`): every `ts`/`tsx` block in `README.md`, `docs/**` and `skills/spice/SKILL.md` type-checks as its own module inside that app, so `@/...` imports resolve to the starter's real files and the app's registered ports apply. A block marked `ts file=src/<path>` is written into the app first (a walkthrough's new files) and removed after its document; a block marked `ts fragment` is skipped and counted.

The app stays on disk when a step fails, and the failure names it.

## Publish (`publish.ts`)

Publishes each package from the tarball `release:verify` packed and checked, so npm gets exactly those files, with `--access public`. A prerelease version (`0.3.0-beta.1`) goes to the `next` dist-tag, anything else to `latest`. A version npm already has is skipped, so a release that failed halfway can be run again.

## Releasing

Push a tag named after the version, from a commit on `main`:

```sh
git tag v0.2.0 && git push origin v0.2.0
```

`.github/workflows/release.yml` runs CI on the tagged commit, then `release:check` with `RELEASE_VERSION` set from the tag, `release:publish`, and creates the GitHub release with generated notes (marked a prerelease when the version has a `-`). Every package gets the tag's version; the versions in the source manifests are not used.

npm trusts the workflow through [trusted publishing](https://docs.npmjs.com/trusted-publishers): it signs in with the job's OIDC token, so no npm token is stored, and every version gets a provenance statement. Each package on npm names `binbandit/spice` and `release.yml` as its trusted publisher, and each package's `repository` must point at this repository.

A new package needs two things before its first release, since npm can only trust a workflow for a package that already exists:

1. Publish a placeholder once by hand (`0.0.0`, its `name`, `repository` and a README), signed in to npm with an account that can publish to the `@usespice` scope.
2. On npmjs.com, in the package's settings, add a trusted publisher: GitHub Actions, `binbandit` / `spice`, workflow `release.yml`, with publishing allowed. Then set publishing access to require two-factor authentication and disallow tokens. A new trusted publisher expires unless a release uses it within two days.

## CI

`.github/workflows/ci.yml` runs on pushes to `main`, pull requests, and first in every release, on Ubuntu and macOS: `bun install --frozen-lockfile`, `bunx tsc -b`, `bunx ultracite check`, `bun run test:ours`, `bun run test:transports`, `bun test packages`, and `bun run release:check` (Ubuntu only, since packing does not depend on the OS; it includes the starter and the doc samples). A Rust job runs `cargo fmt --check`, `cargo clippy --all-targets -D warnings` and `cargo test` in `crates/` (Linux installs Tauri's WebKitGTK libraries first).

`bun run test:oracle` is not in CI: it runs the conformance suite against the original implementation, which `conformance/` loads from a locally installed copy of the app it was extracted from. CI machines do not have it.

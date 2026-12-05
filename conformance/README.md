# @usespice/conformance

The behavioral contract for `@usespice/core`, `@usespice/react` and `@usespice/rpc`. Every test describes behavior through the public API in `src/impl/types.ts` (names from `research/01-dune-core.md`), and every test has been run against the original Dune shipped in the Grok Build app.

```sh
bun run test:oracle   # against the original Dune (SPICE_IMPL=original)
bun run test:ours     # against our packages (SPICE_IMPL=ours, the default)
```

## How it works

- `src/impl/select.ts` picks the implementation from `SPICE_IMPL`; tests import it through `src/support/harness.ts`.
- `src/impl/original.ts` loads the original at test time from the installed app (`DUNE_ORACLE_BUNDLE`, default `../Grok Build.app/.../renderer/assets/startup-shared-BXJ3Jgzh.js`). `scripts/prepare-oracle.ts` writes a rewritten copy to `.oracle-cache/` (gitignored): the chunk's bundled React is swapped for the repo's React, the document chunk's boot statements are dropped, and the internal store/RPC functions get named exports. The serve side of RPC edges comes from the app's `electron-main/dune-devtools.cjs`. The render-trace session and collector chunks are copied with their imports pointed at the rewritten chunks, so the original's lazy session import resolves inside the cache. Every rewrite is anchored, so another build fails loudly, and the cache key includes the rewrite script, so changing it rebuilds the cache.
- `src/impl/ours.ts` maps our packages onto the same `Implementation` type. The implementer owns that file.
- React tests use the repo's React and Testing Library in both modes. Initial renders go through `renderInAct`, because React 19 only retries a Suspense boundary that suspended inside an awaited `act`.

## Clean-room rule

Only this side of the project reads Anysphere's code. The implementer works from the spec, these tests and this README, and never opens the app bundle or `.oracle-cache/`. No Anysphere code is copied into the repo. A test that fails against the original is a spec error: the spec gets corrected and the test asserts what the original does.

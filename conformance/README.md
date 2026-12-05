# @usespice/conformance

The behavioral contract for `@usespice/core`, `@usespice/react`, `@usespice/rpc`, `@usespice/navigation`, `@usespice/deep-links`, and `@usespice/scheduling`. Every test describes behavior through the public API types in `src/impl/`.

```sh
bun run test:conformance
```

## How it works

- `src/impl/spice.ts` maps the workspace packages onto the contract types in `src/impl/types.ts` (and the navigation, deep-link, and scheduling contract files).
- `src/support/harness.ts` exposes the loaded implementation to the test files.
- React tests run against the workspace's React and Testing Library under happy-dom. Initial renders go through `renderInAct`, because React 19 only retries a Suspense boundary that suspended inside an awaited `act`.

# Spice crates

The Rust side of Spice's RPC edges, organized as its own Cargo workspace.

Run lint and tests from `crates/`:

```sh
cargo clippy --all-targets --workspace -- -D warnings
cargo test --workspace
```

| Crate | What it is |
| --- | --- |
| `spice-edge` | The served side of edges, independent of any transport: `EdgeServer`, `Edge`, trust policies, typed events, the frame codec and the probe channel. |
| `spice-edge-tauri` | A Tauri 2 plugin serving those edges to webviews over one ordered channel each. The webview side is `@usespice/transport-tauri`. |

Frames, envelopes, failure codes and texts match `@usespice/rpc` and `@usespice/transport-frames`. `spice-edge/tests/golden.rs` runs the golden fixtures in `packages/transport-frames/fixtures` that the TypeScript side also runs. Brand strings live in each crate's `brand` module.

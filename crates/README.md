# Dune crates

The Rust side of Dune's RPC edges. A Cargo workspace of its own:

```sh
cargo clippy --all-targets --workspace -- -D warnings
cargo test --workspace
```

| Crate | What it is |
| --- | --- |
| `dune-edge` | The served side of edges, independent of any transport: `EdgeServer`, `Edge`, trust policies, typed events, the frame codec and the probe channel. |
| `dune-edge-tauri` | A Tauri 2 plugin serving those edges to webviews over one ordered channel each. The webview side is `@dune/transport-tauri`. |

Frames, envelopes, failure codes and texts match `@dune/rpc` and `@dune/transport-frames`. `dune-edge/tests/golden.rs` runs the golden fixtures in `packages/transport-frames/fixtures` that the TypeScript side also runs. Brand strings live in each crate's `brand` module.

# Orni crates

The Rust side of Orni's RPC edges. A Cargo workspace of its own:

```sh
cargo clippy --all-targets --workspace -- -D warnings
cargo test --workspace
```

| Crate | What it is |
| --- | --- |
| `orni-edge` | The served side of edges, independent of any transport: `EdgeServer`, `Edge`, trust policies, typed events, the frame codec and the probe channel. |
| `orni-edge-tauri` | A Tauri 2 plugin serving those edges to webviews over one ordered channel each. The webview side is `@orni/transport-tauri`. |

Frames, envelopes, failure codes and texts match `@orni/rpc` and `@orni/transport-frames`. `orni-edge/tests/golden.rs` runs the golden fixtures in `packages/transport-frames/fixtures` that the TypeScript side also runs. Brand strings live in each crate's `brand` module.

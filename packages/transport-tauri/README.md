# @usespice/transport-tauri

The webview side of Spice edges served by a Tauri app's Rust core (`crates/spice-edge-tauri`). Built on `@usespice/transport-frames`.

```ts
import { bridgeEdge } from "@usespice/rpc";
import { connectTauri } from "@usespice/transport-tauri";

const transport = await connectTauri();
const notesClient = bridgeEdge(notes, transport);
```

- The webview creates one Tauri `Channel` and hands it to the core (`plugin:spice|connect`). Calls go out through `plugin:spice|post`, the calls of one task per invoke. Replies and events come back on the channel, in order: Tauri's JS channel reorders by index, so a `watch` reply always lands before the pushes after it.
- The core batches whatever is queued into one channel message. Each message costs one `evaluateJavaScript` (and a fetch round trip above 8 KiB), so batching is what makes high event rates possible.
- Values cross as **JSON**: undefined fields are dropped and `NaN` becomes `null`. Use `media://`-style URI schemes, not frames, for large binary data.
- Options: `batching` (`"microtask"` default, or `"none"`), `plugin` (default `"spice"`), and `ipc` (`{ invoke, Channel }`, for tests).

The Rust side needs the plugin registered and `spice:default` in the webview's capability (see `crates/spice-edge-tauri`).

## Measured (transport spike, release build, M4 Max, WKWebView)

Round trips were timed by the core, since WKWebView clamps `performance.now()` to 1 ms and exposes no `SharedArrayBuffer`. Ping p50 0.355 ms / p99 0.641 ms; echo 1 KiB 0.40 ms, 100 KiB 1.18 ms, 1 MiB 4.26 ms (p50); 20,000 concurrent calls at 172 k to 282 k/s (3.5 k/s before calls were coalesced per microtask); events at 1.1 M/s for 64 B and 282 k/s for 1 KiB with 0 out of order, against 77 k/s unbatched. Details: `research/06-app-design.md`, section 10.

`bun run test:conformance` runs the `conformance/src/rpc` suite through this transport against a fake core with a JSON boundary (33 tests).

# @usespice/transport-frames

The frame protocol under Spice's message-based transports, and the client and server engines that speak it over any ordered link. `@usespice/transport-message-port` and `@usespice/transport-tauri` are thin adapters on top; the Rust server (`crates/spice-edge`) speaks the same frames.

```ts
type Frame =
  | { k: "call"; id: number; ch: string; p: unknown } // ch = spice-rpc:<edge>:m:<method> | spice-rpc:<edge>:probe
  | { k: "reply"; id: number; ok: true; v: unknown } // v is the RPC envelope ({ ok: true, value } | { ok: false, failure })
  | { k: "reply"; id: number; ok: false; v: string } // transport miss ("no handler for <ch>")
  | { k: "event"; ch: string; p: unknown }; // ch = spice-rpc:<edge>:e:<event>
```

- **`ok: false` means the transport missed.** A reply with `ok: false` is a transport-level miss (`no handler for <ch>`), so the client rejects and `@usespice/rpc` asks the probe channel whether the method is unknown or the transport is broken. A served call always replies `ok: true` with its envelope, success or failure.
- **A message is a frame or a batch.** With `batching: "microtask"` (the default) frames produced in one task travel as one array, in order; `"none"` sends one frame per message (the unbatched wire).
- **Order is the contract.** Links must keep send order in each direction. That is what makes snapshot-then-push safe: a `watch` reply lands before the pushes that follow it.
- **Robust by default.** Malformed frames are dropped. A batch that cannot be sent (one payload that does not clone) is retried frame by frame, so only the bad call fails. A reply that cannot cross still settles its call. A throwing event listener is reported with `reportError` and does not stop the others.

## API

| Export | What it does |
| --- | --- |
| `createFrameClient(link, { batching? })` | A `ClientTransport` plus `failPending(reason)` and `close(reason?)`. |
| `createFrameServer({ batching? })` | `{ transport, connect(link, sender) }`: one `ServerTransport` for `serveEdge`, any number of links, each its own sender; broadcasts reach every link. |
| `FrameLink` | `{ send(message), listen(receive) }`: what a transport adapter provides. `send` may throw or reject to fail what it carried. |
| `parseFrame`, `framesOf`, `messageOf`, `missDetail` | The codec. |
| `@usespice/transport-frames/testing` | Workspace-only (not published): `loopback()` (an async, structured-cloning link pair), `throughJson`, `conformanceWire` and `runConformanceOver`. |
| `@usespice/transport-frames/fixtures/*.json` | Golden frames and served exchanges, tested here and in `crates/spice-edge`. |

## Golden fixtures

`fixtures/frames.json` lists frames that must read, frames that must be dropped, and batches. `fixtures/exchanges.json` lists call frames and the reply frames a server must answer with, for a small `notes` edge defined the same way in both test runners. Both the TypeScript server here and the Rust `EdgeServer` pass them; only `edge/invalid-args` wording differs by language (serde vs Standard Schema), so those cases compare the code and the `<method>: args<path>: ` prefix.

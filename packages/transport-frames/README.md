# @usespice/transport-frames

The frame protocol under Spice's message-based transports, and the client and server engines that speak it over any ordered link. `@usespice/transport-message-port` and `@usespice/transport-tauri` are thin adapters on top; the Rust server (`crates/spice-edge`) speaks the same frames.

```ts
type Frame =
  | { k: "call"; id: number; ch: string; p: unknown } // ch = spice-rpc:<edge>:m:<method> | spice-rpc:<edge>:probe
  | { k: "reply"; id: number; ok: true; v: unknown } // v is the RPC envelope ({ ok: true, value } | { ok: false, failure })
  | { k: "reply"; id: number; ok: false; v: string } // transport failure, e.g. "no handler for <ch>"
  | { k: "event"; ch: string; p: unknown }; // ch = spice-rpc:<edge>:e:<event>
```

- **`ok: false` signals a transport failure.** A missing handler, a failed installation or an undeliverable reply rejects the call. `@usespice/rpc` asks the probe channel whether the method is unknown or the transport is broken. A delivered envelope travels with `ok: true` even when the envelope contains an RPC failure.
- **A message is a frame or a batch.** With `batching: "microtask"` (the default) frames produced in one task travel as one array, in order; `"none"` sends one frame per message (the unbatched wire).
- **Order is the contract.** Links must keep send order in each direction. That is what makes snapshot-then-push safe: a `watch` reply lands before the pushes that follow it.
- **Robust by default.** Malformed frames are dropped. A batch that cannot be sent (one payload that does not clone) is retried frame by frame, so only the bad call fails. A reply that cannot cross still settles its call. A throwing event listener is reported with `reportError` and does not stop the others.

## API

| Export | What it does |
| --- | --- |
| `createFrameClient(link, options?)` | A `ClientTransport` plus `release()`, `failPending(reason)` and `close(reason?)`. |
| `createFrameServer({ batching?, onMiss?, missKey? })` | One `transport` for `serveEdge`. Each `connect(link, sender)` registers a link with its own sender and returns a disconnect function. Broadcasts reach every link. |
| `FrameLink` | `{ send(message), listen(receive) }`: what a transport adapter provides. `send` may throw or reject to fail what it carried. |
| `parseFrame`, `framesOf`, `messageOf`, `missDetail` | The codec. |
| `@usespice/transport-frames/testing` | Workspace-only (not published): `loopback()` (an async, structured-cloning link pair), `throughJson`, `conformanceWire` and `runConformanceOver`. |
| `@usespice/transport-frames/fixtures/*.json` | Golden frames and served exchanges, tested here and in `crates/spice-edge`. |

## Installing handlers on demand

Without `FrameServerOptions.onMiss`, a missing channel immediately returns `missDetail(channel)`. An optional `onMiss(channel)` may install handlers synchronously or return a promise. Concurrent misses share one installation per `missKey(channel)` across all links. The key defaults to the full channel. For RPC, use the edge name to group method and probe channels and install them together with `serveEdge`.

After installation, each connected caller retries its own lookup once. An uninstalled channel still gets `missDetail(channel)`. Installed handlers take the direct path on later calls. A thrown or rejected load fails all waiting calls with its error text. The server forgets completed loads, so future misses can retry. Disconnecting during installation drops that link's waiting calls.

## Holding incoming frames

`FrameClientOptions` accepts `batching` and the following startup options. Without a hold, replies and events dispatch synchronously.

| Option | Default | Effect |
| --- | --- | --- |
| `holdIncoming` | `false` | Queue incoming replies and events until `client.release()`. Outgoing calls keep their normal batching. |
| `drainBudgetMs` | `6` | Yield after this much visible work, always processing at least one frame per slice. |
| `isHidden()` | Returns `false` | Skip the time limit while hidden. |
| `now()` | `performance.now()` | Read monotonic milliseconds. |
| `scheduleDrain(run)` | A zero-delay timer | Schedule the next slice as a later task and return a function that cancels it. |

Call `release()` before awaiting a held reply. It starts draining immediately and is safe to repeat. New arrivals join the tail. The client yields between a reply and a following event even while hidden so the reply's promise chain can finish first. When the queue empties, delivery returns to synchronous dispatch.

`close` and `failPending` both cancel scheduled work, discard queued frames and reject pending calls. `failPending` leaves the client usable and preserves a hold that has yet to be released.

## Golden fixtures

`fixtures/frames.json` lists frames that must read, frames that must be dropped, and batches. `fixtures/exchanges.json` lists call frames and the reply frames a server must answer with, for a small `notes` edge defined the same way in both test runners. Both the TypeScript server here and the Rust `EdgeServer` pass them; only `edge/invalid-args` wording differs by language (serde vs Standard Schema), so those cases compare the code and the `<method>: args<path>: ` prefix.

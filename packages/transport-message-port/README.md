# @usespice/transport-message-port

Spice edges over a `MessagePort` and everything shaped like one: web workers and a worker's `self`, ports transferred to iframes, Node and Bun `worker_threads` (`Worker`, `parentPort`, `MessageChannel`), and Electron's `MessagePortMain` and utility-process `process.parentPort`. Built on `@usespice/transport-frames`; messages are structured clones, so `Uint8Array`, `Date` and `Map` cross intact.

```ts
// worker.ts
import { createPortServer } from "@usespice/transport-message-port";
const server = createPortServer<"page">();
serveEdge(notes, { transport: server.transport, trust, handlers });
server.connect(self, "page");

// page.ts
import { connectPort } from "@usespice/transport-message-port";
const notesClient = bridgeEdge(
  notes,
  connectPort(new Worker(new URL("./worker.ts", import.meta.url)))
);
```

| Export | What it does |
| --- | --- |
| `connectPort(port, options?)` | The client: a `FrameClient` (`ClientTransport` + `release`, `failPending`, `close`). Accepts all `FrameClientOptions` from `@usespice/transport-frames` (`batching`, `holdIncoming`, `drainBudgetMs`, `isHidden`, `now`, `scheduleDrain`). |
| `createPortServer(options?)` | `{ transport, connect(port, sender) }`; one server for many ports, each port its own sender. Accepts `FrameServerOptions` (`batching`, `onMiss`, `missKey`). `connect` returns a disconnect function. |
| `portLink(port)` | The `FrameLink` for composing with `@usespice/transport-frames` directly. |
| `EventTargetPort`, `EmitterPort`, `Port` | The port shapes accepted. Emitter ports work whether listeners get `{ data }` (Electron) or the value itself (Node's `Worker`). |

`addEventListener` ports are `start()`ed on connect. When the other side dies (a crashed worker, a closed window), call `failPending` or `close` on the client; a new port means a new client.

## Batching

Calls and pushes made in one task share one `postMessage` by default (`batching: "microtask"`); `"none"` sends one frame per message (the unbatched wire). `bun run bench` measures it with the server in a worker thread (Bun 1.4.5, M4 Max, two runs each):

|                         | `none`           | `microtask`          |
| ----------------------- | ---------------- | -------------------- |
| 200,000 events          | 356 k to 672 k/s | **796 k to 961 k/s** |
| 20,000 concurrent calls | 171 k to 277 k/s | 187 k to 289 k/s     |
| sequential round trip   | 69 to 124 µs     | 30 to 139 µs         |

Batching pays off where many frames are produced together (pushes, a screen's stores loading at once) and costs a lone frame only a microtask. Browsers charge more per `postMessage` than Bun, so the gain there should be larger; it was not measured.

`bun run test:conformance` runs the `conformance/src/rpc` suite over a real `MessageChannel`.

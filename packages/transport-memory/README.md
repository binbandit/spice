# @usespice/transport-memory

A server and any number of clients in one realm: for tests, and for apps that run their edges in the same JavaScript context. `@usespice/rpc` ships no transport, so this is the in-memory one.

```ts
import { bridgeEdge, serveEdge } from "@usespice/rpc";
import { createMemoryTransport } from "@usespice/transport-memory";

const memory = createMemoryTransport<{ readonly window: string }>();
serveEdge(notes, { transport: memory.server, trust, handlers });
const client = bridgeEdge(notes, memory.connect({ window: "main" }));
```

- `connect(sender)` makes a client whose calls reach the server as `sender`; every client hears every broadcast.
- Handlers run synchronously inside `invoke`, and broadcasts reach listeners before `broadcast` returns, so tests need no waiting.
- **Payloads, replies and events are structured-cloned** (`clone: false` turns it off). Values that a MessagePort could not carry fail here too, and neither side can mutate what the other holds.
- A channel nobody handles rejects with `no handler for <channel>`, like the frame transports. A throwing listener is reported with `reportError`; the others still run.

`bun run test:conformance` runs the `conformance/src/rpc` suite over this transport (33 tests).

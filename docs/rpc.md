# RPC edges and transports

An **edge** is a typed request/reply contract between two processes: the UI and a worker, a webview and a Rust core, a renderer and a main process. One declaration types both sides. `@usespice/rpc` has no transport of its own; pick one below.

## Declaring an edge

Put the declaration in a module both sides import.

```ts file=src/edges/notes.ts
// src/edges/notes.ts
import {
  declareRpcEdge,
  rpcMethod,
  rpcNullableMethod,
  rpcOptional,
  rpcString,
  rpcType,
} from "@usespice/rpc";

export interface Note {
  readonly id: string;
  readonly title: string;
  readonly body: string;
}

export const notesEdge = declareRpcEdge("notes", {
  methods: {
    list: rpcMethod<readonly Note[]>().noArgs,
    get: rpcNullableMethod<Note>().args({ id: rpcString() }),
    update: rpcMethod<Note>().args({
      id: rpcString(),
      title: rpcOptional(rpcString()),
      body: rpcOptional(rpcString()),
    }),
  },
  events: rpcType<{ changed: { note: Note }; removed: { id: string } }>(),
});
```

- Methods are `rpcMethod<Reply>()` or `rpcNullableMethod<Reply>()` (reply may be `null`), then `.noArgs` or `.args(...)`.
- `.args` takes a record of validators (`rpcString`, `rpcNumber` (finite), `rpcBoolean`, `rpcBytes`, `rpcLiteral`, `rpcOptional`, `rpcNullable`, `rpcUnion`, `rpcArray`, `rpcRecord`, `rpcObject`, `rpcUnknown`) or any Standard Schema v1 value (Zod, Valibot, ArkType).
- Events are typed with `rpcType<{ name: Payload }>()` and pushed by the server.
- Edge and method names become wire channels: `spice-rpc:<edge>:m:<method>`, `spice-rpc:<edge>:e:<event>`, `spice-rpc:<edge>:probe`.

## Serving

```ts file=src/backend/notes.ts
// src/backend/notes.ts
import { serveEdge } from "@usespice/rpc";
import type { EdgeServer, EventsOf, ServerTransport } from "@usespice/rpc";

import { notesEdge } from "@/edges/notes";
import type { Note } from "@/edges/notes";

export const serveNotes = (transport: ServerTransport<string>) => {
  const notes = new Map<string, Note>();
  // Annotated because the handlers below emit through it.
  const server: EdgeServer<EventsOf<typeof notesEdge>> = serveEdge(notesEdge, {
    transport,
    trust: {
      app: {
        kind: "open",
        why: "only the app's own page talks to this worker",
      },
    },
    handlers: {
      list: { trust: "app", run: () => [...notes.values()] },
      get: { trust: "app", run: ({ id }) => notes.get(id) ?? null },
      update: {
        trust: "app",
        run: ({ id, ...patch }, _sender, { fail }) => {
          const note = notes.get(id);
          if (note === undefined) {
            throw fail("notes/not-found", `no note ${id}`);
          }
          const next = { ...note, ...patch };
          notes.set(id, next);
          server.emit("changed", { note: next });
          return next;
        },
      },
    },
  });
  return server;
};
```

Every handler names a **trust policy**: `{ kind: "open", why }`, or `{ kind: "require", test(sender), denial }` to check the sender (a window label, a worker id). A missing policy or handler throws `EdgeTrustPolicyMissingError` from `serveEdge`. The server checks, in order:

1. Trust. A failed `require` replies `edge/untrusted-sender` and the handler never runs. A `test` that throws denies.
2. Arguments, against the declared validators. `edge/invalid-args` names the path (`update: args.title: must be string, got number`); undeclared fields are dropped.
3. The handler. Its return value is the reply. `throw fail(code, detail)` replies with your own code; any other throw replies `edge/handler-failed`.

A custom Standard Schema validator must return an object. Success requires an own `value` property, even when the value is `undefined`. If `issues` is defined, it must be a nonempty array. Its first issue needs a string `message` and may have a path of property keys or `{ key }` segments. A malformed result, a throwing getter or a thrown validation error produces `edge/validator-failed` and skips the handler.

For `edge/invalid-args`, the server shows the first issue and appends ` (+N more)` for additional issues. It limits the formatted path to 120 UTF-16 code units and the message to 200. The probe also limits an unknown method name to 200. A shortened field ends in `…` within that limit, keeping surrogate pairs intact.

## Calling

```ts
import { bridgeEdge, EdgeCallFailure } from "@usespice/rpc";
import type { ClientTransport } from "@usespice/rpc";

import { notesEdge } from "@/edges/notes";

export const tour = async (transport: ClientTransport) => {
  const notes = bridgeEdge(notesEdge, transport);
  const note = await notes.get({ id: "n1" }); // Note | null, typed from the declaration
  console.info(note?.title);
  const stop = notes.subscribe({
    changed: (event) => console.info(event.note.title),
  });

  try {
    await notes.update({ id: "missing" });
  } catch (error) {
    if (error instanceof EdgeCallFailure && error.code === "notes/not-found") {
      // your own code from fail()
    }
  }
  return stop;
};
```

Replies travel as envelopes (`{ ok: true, value }` or `{ ok: false, failure: { code, detail } }`); the client unwraps them and throws `EdgeCallFailure` (`message` is `<code>: <detail>`). When the transport itself fails, the client asks the edge's probe channel whether the method exists, so an older server answers `edge/unknown-method` instead of `edge/transport-failed`.

For call timing, pass `{ measures }` as the third argument to `bridgeEdge`. The `RpcMeasures` sink supplies `now()` and `record(entry)`. Its optional `active` flag can be a getter. The client reads it once when the call begins. A value of `false` skips both clock reads and recording. A value of `true` or an omitted flag enables timing for the whole call, including failures.

In an app, edge clients are **ports**: build them once at boot and hand them to `createStores`. Stores call them; components never do (see [Building an app](agents/building-an-app.md)).

Failure codes: `edge/untrusted-sender`, `edge/invalid-args`, `edge/validator-failed`, `edge/handler-failed`, `edge/unknown-method`, `edge/transport-failed`, plus your own. To show a failure as UI state, turn it into a `ClassifiedFailure` inside a resource's `read`.

## Transports

| Transport | Use it for | Values cross as |
| --- | --- | --- |
| `@usespice/transport-memory` | Tests; edges served in the same JS context. | Structured clones (`clone: false` to share). |
| `@usespice/transport-message-port` | Web workers, iframes, `worker_threads`, Electron `MessagePortMain` and utility processes. | Structured clones (`Uint8Array`, `Date`, `Map` intact). |
| `@usespice/transport-tauri` | A Tauri 2 webview talking to a Rust core. | JSON. |

All three keep order per direction, so a reply always lands before the events pushed after it ("snapshot then push" is safe). The message transports batch the frames produced in one task into one message by default (`batching: "microtask"`).

### Memory

```ts
import { bridgeEdge } from "@usespice/rpc";
import { createMemoryTransport } from "@usespice/transport-memory";

import { serveNotes } from "@/backend/notes";
import { notesEdge } from "@/edges/notes";

const memory = createMemoryTransport<string>();
serveNotes(memory.server);
const notes = bridgeEdge(notesEdge, memory.connect("test"));
```

Handlers run synchronously inside the call and broadcasts arrive before `emit` returns, so tests need no waiting.

### MessagePort (web worker)

```ts
// src/backend/worker.ts
import { createPortServer } from "@usespice/transport-message-port";

import { serveNotes } from "@/backend/notes";

const server = createPortServer<string>();
serveNotes(server.transport);
server.connect(self, "page");
```

```ts
// src/app/ports.ts
import { bridgeEdge } from "@usespice/rpc";
import { connectPort } from "@usespice/transport-message-port";

import { notesEdge } from "@/edges/notes";

const worker = new Worker(new URL("../backend/worker.ts", import.meta.url), {
  type: "module",
});
export const notes = bridgeEdge(notesEdge, connectPort(worker));
```

One server can serve many ports; each `connect(port, sender)` names the sender its handlers see. When the other side dies, call `failPending` or `close` on the client.

### Loading handlers on demand

`createPortServer` passes its options to `createFrameServer` in `@usespice/transport-frames`. Supply `onMiss(channel)` to install handlers when the first call arrives. By default, concurrent misses for the same channel across all links share the installation. A `missKey(channel)` can group every method and the probe of an edge.

```ts
import { CHANNEL_PREFIX } from "@usespice/rpc";
import { createPortServer } from "@usespice/transport-message-port";

const prefix = `${CHANNEL_PREFIX}:notes:`;
let installed = false;
const server = createPortServer<string>({
  missKey: (channel) => (channel.startsWith(prefix) ? prefix : channel),
  onMiss: async (channel) => {
    if (installed || !channel.startsWith(prefix)) {
      return;
    }
    const { serveNotes } = await import("@/backend/notes");
    serveNotes(server.transport);
    installed = true;
  },
});
server.connect(self, "page");
```

Each waiting call looks up its own channel again after installation. A missing method still gets the usual transport miss, so the client can ask the newly installed probe. The `installed` guard keeps subsequent unknown methods from reinstalling the edge. A failed load rejects waiting calls at the transport level and a later miss can retry. Disconnecting during the load drops that link's calls.

### Holding incoming frames during startup

`connectPort` and `createFrameClient` normally dispatch frames immediately. Use `holdIncoming: true` when subscriptions need to be ready before the first events arrive. Outgoing calls still leave immediately according to the batching setting. Call `release()` before awaiting their replies.

```ts
import { bridgeEdge } from "@usespice/rpc";
import { connectPort } from "@usespice/transport-message-port";

import { notesEdge } from "@/edges/notes";

export const connectNotes = (
  worker: Worker,
  onRemoval: (id: string) => void
) => {
  const transport = connectPort(worker, {
    holdIncoming: true,
    isHidden: () => document.hidden,
  });
  const notes = bridgeEdge(notesEdge, transport);
  const stop = notes.subscribe({ removed: ({ id }) => onRemoval(id) });
  transport.release();
  return { notes, stop, transport };
};
```

Release starts the first slice immediately. Frames arriving during the drain join the queue in order. Each slice processes at least one frame and yields between a reply and a following event so promise handlers can run. The default `drainBudgetMs` is 6. Returning `true` from `isHidden()` skips the time limit. Tests can supply a monotonic `now()` and a `scheduleDrain(run)` that returns a cancellation function. Once the queue empties, dispatch is synchronous again. Both `failPending` and `close` cancel the scheduled slice and discard queued frames.

### Tauri and Rust

The webview side:

```ts
import { bridgeEdge } from "@usespice/rpc";
import { connectTauri } from "@usespice/transport-tauri";

import { notesEdge } from "@/edges/notes";

const transport = await connectTauri();
export const notes = bridgeEdge(notesEdge, transport);
```

The Rust side serves the same edge with `spice-edge` and the `spice-edge-tauri` plugin:

```rust
use spice_edge::{Edge, EdgeError, EdgeServer, NoArgs, ServeError, Trust};

tauri::Builder::default()
    .plugin(spice_edge_tauri::init(|_app, _hub| {
        let mut server = EdgeServer::new();
        server.serve(
            Edge::new("notes", Trust::open("only this app's windows reach the core"))
                .method("count", |_: NoArgs, _call| async { Ok::<_, EdgeError>(3) }),
        )?;
        Ok::<_, ServeError>(server)
    }));
```

Grant `spice:default` in the webview's capability (`{ "permissions": ["core:default", "spice:default"] }`), and only to webviews that run your own code.

- Arguments are decoded with serde; undeclared fields are dropped and `invalid-args` names the path, as in TypeScript.
- `EdgeError::fail(code, detail)` is `fail(...)`; any other error is `edge/handler-failed`.
- Events implement `Event` (`const EDGE`, `const NAME`); `hub.emit(&event)` pushes to every connected webview. Reach the hub from any handle with `app.spice()`.
- Values cross as JSON: `undefined` fields are dropped and `NaN` becomes `null`. Serve large binary data through a URI scheme, not edges.

See [Spice crates](../crates/README.md) ([`spice-edge`](../crates/spice-edge/README.md) and [`spice-edge-tauri`](../crates/spice-edge-tauri/README.md)) for the full API.

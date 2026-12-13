# @usespice/rpc

Typed request/reply edges between processes: one declaration types both the client and the server, arguments are validated on the server with Standard Schema, and every reply is an envelope. Transport-agnostic (Electron IPC, a MessagePort, Tauri `invoke`); no dependency on `@usespice/core`.

- **Channels**: `spice-rpc:<edge>:m:<method>` per method, `spice-rpc:<edge>:e:<event>` per event, `spice-rpc:<edge>:probe` per edge.
- **Envelopes**: `{ ok: true, value }` or `{ ok: false, failure: { code, detail } }`; clients throw `EdgeCallFailure` (`message` is `${code}: ${detail}`).
- **Server order**: trust policy first (`edge/untrusted-sender`, reported, handler never runs), then argument validation (`edge/invalid-args` with the path, `edge/validator-failed` for a broken validator, undeclared fields dropped), then the handler (`edge/handler-failed`, or the handler's own `fail(code, detail)`).
- **Diagnosis**: when the transport rejects, the client asks the probe channel whether the method exists, so an older server answers `edge/unknown-method` instead of `edge/transport-failed`.

## API

| Export | What it does |
| --- | --- |
| `declareRpcEdge(edge, { methods, events? })` | A frozen edge declaration. |
| `rpcMethod<Reply>()`, `rpcNullableMethod<Reply>()` | Method builders: `.noArgs`, `.args({ field: validator })` or `.args(anyStandardSchema)`. |
| `rpcType<Events>()` | Declares the event payload types. |
| `rpcString`, `rpcNumber` (finite), `rpcBoolean`, `rpcBytes`, `rpcLiteral`, `rpcOptional`, `rpcNullable`, `rpcUnion`, `rpcArray`, `rpcRecord`, `rpcObject`, `rpcUnknown` | Field validators; Standard Schema v1, vendor `spice`. |
| `bridgeEdge(declaration, transport, { measures? })` | The client: one method per declared method, plus `subscribe(handlers)` when the edge has events. |
| `RpcMeasures` | A sink with `now()`, `record(entry)` and optional `active`. The client reads `active` once at call start. Only `false` skips both clock reads and recording. |
| `serveEdge(declaration, { transport, trust, handlers, report? })` | The server: `emit(event, payload)` and `dispose()`. |
| `methodChannel`, `eventChannel`, `probeChannel`, `EDGE_*` codes | The wire grammar. |
| `EdgeCallFailure`, `EdgeTrustPolicyMissingError`, `RpcMethodDeclarationError` | Errors. |

## Example

```ts
import {
  bridgeEdge,
  declareRpcEdge,
  rpcMethod,
  rpcString,
  rpcType,
  serveEdge,
} from "@usespice/rpc";
import type { ClientTransport, ServerTransport } from "@usespice/rpc";

export const notes = declareRpcEdge("notes", {
  methods: {
    count: rpcMethod<number>().noArgs,
    rename: rpcMethod<null>().args({ id: rpcString(), title: rpcString() }),
  },
  events: rpcType<{ changed: { id: string } }>(),
});

const titles = new Map<string, string>();

// Main process: every method names a trust policy.
export const serveNotes = (
  transport: ServerTransport<{ readonly trusted: boolean }>
) =>
  serveEdge(notes, {
    transport,
    trust: {
      app: {
        kind: "require",
        test: (sender) => sender.trusted,
        denial: "only app windows may edit notes",
      },
      open: { kind: "open", why: "counts are public" },
    },
    handlers: {
      count: { trust: "open", run: () => titles.size },
      rename: {
        trust: "app",
        run: ({ id, title }, _sender, { fail }) => {
          if (title === "") {
            throw fail("notes/empty-title", "a note needs a title");
          }
          titles.set(id, title);
          return null;
        },
      },
    },
  });

// Renderer: typed methods and events from the same declaration.
export const useNotes = (transport: ClientTransport) => {
  const client = bridgeEdge(notes, transport);
  const stop = client.subscribe({
    changed: ({ id }) => console.info("changed", id),
  });
  return { client, stop };
};
```

## Notes

- `rpcOptional(v)` outputs `T | undefined` and `rpcObject` leaves a missing optional field out of its value, so handler args type optional fields as `field?: T`.
- A Standard Schema success must have its own `value` property, even for `undefined`. A rejection needs a nonempty `issues` array whose first issue has a string `message` and an optional valid `path`. Malformed results and throwing getters produce `edge/validator-failed` before the handler runs.
- `edge/invalid-args` shows the first issue and adds ` (+N more)` for additional issues. Its formatted path fits 120 UTF-16 code units. Its message and the unknown method name in a probe reply each fit 200. These limits include the trailing `…` when shortened and preserve surrogate pairs.
- A trust `test` that throws denies the call: trust fails closed.
- Devtools: with a hook installed (`globalThis.__SPICE_DEVTOOLS_HOOK__`), `serveEdge` registers an `rpc-edge` target `{ name, role: "serve", methods }` until `dispose`, and `bridgeEdge` one with `role: "bridge"`. rpc reads the hook itself, so it does not depend on `@usespice/core`; `measures` covers call timing.

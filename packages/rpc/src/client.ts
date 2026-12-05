import { EdgeBridge } from "@/bridge";
import type { AnyEdge, AnyMethod } from "@/declaration";
import { registerEdge } from "@/devtools";
import type { EdgeClient } from "@/edge-types";
import type { RpcMeasures } from "@/measures";
import type { ClientTransport } from "@/transport";

export interface BridgeOptions {
  readonly measures?: RpcMeasures;
}

// A `.noArgs` method is called with nothing and still sends an object, which is what its server validates.
const payloadFor = (method: AnyMethod, args: unknown): unknown =>
  method.schema === null ? {} : args;

/**
 * The client side of an edge: `client.<method>(args)` invokes `spice-rpc:<edge>:m:<method>` and unwraps the
 * envelope. Arguments are not validated here; the server validates them.
 */
export function bridgeEdge<E extends AnyEdge>(
  declaration: E,
  transport: ClientTransport,
  options?: BridgeOptions
): EdgeClient<E>;
export function bridgeEdge(
  declaration: AnyEdge,
  transport: ClientTransport,
  options: BridgeOptions = {}
): object {
  const bridge = new EdgeBridge(
    declaration.edge,
    transport,
    options.measures ?? null
  );
  const methods = Object.fromEntries(
    Object.entries(declaration.methods).map(([name, method]) => [
      name,
      (args?: unknown) => bridge.call(name, payloadFor(method, args)),
    ])
  );
  const events = declaration.hasEvents
    ? {
        subscribe: (
          handlers: Readonly<
            Record<string, ((payload: unknown) => void) | undefined>
          >
        ) => bridge.listen(handlers),
      }
    : {};
  // A bridge lives as long as the process that made it, so its devtools registration is never released.
  registerEdge({
    kind: "rpc-edge",
    methods: Object.keys(declaration.methods),
    name: declaration.edge,
    role: "bridge",
  });
  return Object.freeze({ ...methods, ...events });
}

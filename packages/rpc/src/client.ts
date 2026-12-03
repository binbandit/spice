import { eventChannel, methodChannel, probeChannel } from "@/channels";
import {
  EDGE_HANDLER_FAILED,
  EDGE_TRANSPORT_FAILED,
  EDGE_UNKNOWN_METHOD,
} from "@/codes";
import type { AnyEdge } from "@/declaration";
import { EdgeCallFailure } from "@/edge-call-failure";
import type { EdgeClient } from "@/edge-types";
import { isEnvelope, messageOf } from "@/envelope";
import type { ClientTransport, Unsubscribe } from "@/transport";

export interface RpcMeasure {
  readonly kind: "rpc";
  readonly edge: string;
  readonly method: string;
  readonly ok: boolean;
  readonly failureCode: string | null;
}

/** A timing sink; `@dune/core`'s `Measures` fits it, so one sink can serve stores and edges. */
export interface RpcMeasures {
  readonly now: () => number;
  readonly record: (entry: {
    readonly startMs: number;
    readonly durationMs: number;
    readonly detail: RpcMeasure;
  }) => void;
}

export interface BridgeOptions {
  readonly measures?: RpcMeasures;
}

type Outcome =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly failure: EdgeCallFailure };

const caller = (
  edge: string,
  transport: ClientTransport,
  measures: RpcMeasures | undefined
) => {
  // Calls fail asynchronously, far from their call site; a synthetic frame names the edge method so error
  // reporting can group failures by method without capturing a stack on every call.
  const failure = (
    method: string,
    code: string,
    detail: string
  ): EdgeCallFailure => {
    const error = new EdgeCallFailure(code, detail);
    error.stack = `${error.stack ?? error.message}\n    at ${edge}.${method} (dune-edge:${edge}.${method}:1:1)`;
    return error;
  };

  // A transport error alone cannot tell "the server is older and lacks this method" from "the link is down".
  const diagnose = async (
    method: string,
    transportError: unknown
  ): Promise<EdgeCallFailure> => {
    try {
      const probe = await transport.invoke(probeChannel(edge), method);
      if (
        isEnvelope(probe) &&
        !probe.ok &&
        probe.failure.code === EDGE_UNKNOWN_METHOD
      ) {
        return failure(method, EDGE_UNKNOWN_METHOD, probe.failure.detail);
      }
    } catch {
      // the probe failing as well means the transport itself is down
    }
    return failure(method, EDGE_TRANSPORT_FAILED, messageOf(transportError));
  };

  const settle = async (method: string, payload: unknown): Promise<Outcome> => {
    let reply: unknown;
    try {
      reply = await transport.invoke(methodChannel(edge, method), payload);
    } catch (error) {
      return { failure: await diagnose(method, error), ok: false };
    }
    if (!isEnvelope(reply)) {
      return {
        failure: failure(
          method,
          EDGE_HANDLER_FAILED,
          "The edge replied outside its envelope."
        ),
        ok: false,
      };
    }
    return reply.ok
      ? { ok: true, value: reply.value }
      : {
          failure: failure(method, reply.failure.code, reply.failure.detail),
          ok: false,
        };
  };

  return async (method: string, payload: unknown): Promise<unknown> => {
    const startMs = measures?.now() ?? 0;
    const outcome = await settle(method, payload);
    measures?.record({
      detail: {
        edge,
        failureCode: outcome.ok ? null : outcome.failure.code,
        kind: "rpc",
        method,
        ok: outcome.ok,
      },
      durationMs: measures.now() - startMs,
      startMs,
    });
    if (!outcome.ok) {
      throw outcome.failure;
    }
    return outcome.value;
  };
};

/**
 * The client side of an edge: `client.<method>(args)` invokes `dune-rpc:<edge>:m:<method>` and unwraps the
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
  const { edge } = declaration;
  const call = caller(edge, transport, options.measures);
  const methods = Object.entries(declaration.methods).map(([name, method]) => [
    name,
    method.schema === null
      ? () => call(name, {})
      : (args: unknown) => call(name, args),
  ]);
  const subscribe = (
    handlers: Readonly<Record<string, ((payload: unknown) => void) | undefined>>
  ): Unsubscribe => {
    const stops = Object.entries(handlers).flatMap(([event, handler]) =>
      handler === undefined
        ? []
        : [transport.on(eventChannel(edge, event), handler)]
    );
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  };
  return Object.freeze({
    ...Object.fromEntries(methods),
    ...(declaration.hasEvents ? { subscribe } : {}),
  });
}

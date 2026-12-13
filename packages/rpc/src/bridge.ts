import { EDGE_FRAME_SOURCE } from "@/brand";
import { eventChannel, methodChannel, probeChannel } from "@/channels";
import {
  EDGE_HANDLER_FAILED,
  EDGE_TRANSPORT_FAILED,
  EDGE_UNKNOWN_METHOD,
} from "@/codes";
import { EdgeCallFailure } from "@/edge-call-failure";
import { isEnvelope, messageOf } from "@/envelope";
import type { RpcMeasures } from "@/measures";
import type { ClientTransport, Unsubscribe } from "@/transport";

/** What one invoke produced, before anyone interpreted it. */
type Delivery =
  | { readonly kind: "reply"; readonly reply: unknown }
  | { readonly kind: "lost"; readonly error: unknown };

/** What a call amounts to. */
type Settlement =
  | { readonly kind: "value"; readonly value: unknown }
  | {
      readonly kind: "failure";
      readonly code: string;
      readonly detail: string;
    };

const failure = (code: string, detail: string): Settlement => ({
  code,
  detail,
  kind: "failure",
});

/**
 * The client side of one edge. A call is delivered, then interpreted: an envelope speaks for itself, and a lost
 * delivery is explained by asking the edge's probe whether the method exists at all (an older server) or the
 * link itself is down.
 */
export class EdgeBridge {
  readonly #edge: string;
  readonly #transport: ClientTransport;
  readonly #measures: RpcMeasures | null;

  constructor(
    edge: string,
    transport: ClientTransport,
    measures: RpcMeasures | null
  ) {
    this.#edge = edge;
    this.#transport = transport;
    this.#measures = measures;
  }

  async call(method: string, payload: unknown): Promise<unknown> {
    const measures = this.#measures?.active === false ? null : this.#measures;
    const startMs = measures?.now() ?? 0;
    const settlement = await this.#settle(method, payload);
    if (measures !== null) {
      this.#record(measures, method, startMs, settlement);
    }
    if (settlement.kind === "failure") {
      throw this.#failure(method, settlement);
    }
    return settlement.value;
  }

  listen(
    handlers: Readonly<Record<string, ((payload: unknown) => void) | undefined>>
  ): Unsubscribe {
    const stops: Unsubscribe[] = [];
    for (const [event, handler] of Object.entries(handlers)) {
      if (handler !== undefined) {
        stops.push(
          this.#transport.on(eventChannel(this.#edge, event), handler)
        );
      }
    }
    return () => {
      for (const stop of stops.splice(0)) {
        stop();
      }
    };
  }

  async #deliver(channel: string, payload: unknown): Promise<Delivery> {
    try {
      return {
        kind: "reply",
        reply: await this.#transport.invoke(channel, payload),
      };
    } catch (error) {
      return { error, kind: "lost" };
    }
  }

  async #settle(method: string, payload: unknown): Promise<Settlement> {
    const delivery = await this.#deliver(
      methodChannel(this.#edge, method),
      payload
    );
    if (delivery.kind === "lost") {
      return this.#explainLoss(method, delivery.error);
    }
    const { reply } = delivery;
    if (!isEnvelope(reply)) {
      return failure(
        EDGE_HANDLER_FAILED,
        "The edge replied outside its envelope."
      );
    }
    return reply.ok
      ? { kind: "value", value: reply.value }
      : failure(reply.failure.code, reply.failure.detail);
  }

  async #explainLoss(method: string, error: unknown): Promise<Settlement> {
    const probe = await this.#deliver(probeChannel(this.#edge), method);
    const refusal =
      probe.kind === "reply" && isEnvelope(probe.reply) && !probe.reply.ok
        ? probe.reply.failure
        : null;
    if (refusal?.code === EDGE_UNKNOWN_METHOD) {
      return failure(EDGE_UNKNOWN_METHOD, refusal.detail);
    }
    // A served method, or a probe lost too: the transport failed, and its own error says how.
    return failure(EDGE_TRANSPORT_FAILED, messageOf(error));
  }

  // Calls fail asynchronously, far from their call site; a synthetic frame names the edge method so error
  // reporting can group failures by method without capturing a stack on every call.
  #failure(
    method: string,
    settlement: Settlement & { readonly kind: "failure" }
  ): EdgeCallFailure {
    const error = new EdgeCallFailure(settlement.code, settlement.detail);
    const site = `${this.#edge}.${method}`;
    error.stack = `${error.stack ?? error.message}\n    at ${site} (${EDGE_FRAME_SOURCE}:${site}:1:1)`;
    return error;
  }

  #record(
    measures: RpcMeasures,
    method: string,
    startMs: number,
    settlement: Settlement
  ): void {
    measures.record({
      detail: {
        edge: this.#edge,
        failureCode: settlement.kind === "failure" ? settlement.code : null,
        kind: "rpc",
        method,
        ok: settlement.kind === "value",
      },
      durationMs: measures.now() - startMs,
      startMs,
    });
  }
}

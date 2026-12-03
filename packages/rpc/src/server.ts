import type { StandardSchemaV1 } from "@standard-schema/spec";

import { eventChannel, methodChannel, probeChannel } from "@/channels";
import {
  EDGE_HANDLER_FAILED,
  EDGE_INVALID_ARGS,
  EDGE_UNKNOWN_METHOD,
  EDGE_UNTRUSTED_SENDER,
  EDGE_VALIDATOR_FAILED,
} from "@/codes";
import type { AnyEdge, EventMap } from "@/declaration";
import { registerEdge } from "@/devtools";
import { EdgeCallFailure } from "@/edge-call-failure";
import { EdgeTrustPolicyMissingError } from "@/edge-trust-policy-missing-error";
import type { ArgsOf, EventsOf, ReplyOf } from "@/edge-types";
import { failed, messageOf } from "@/envelope";
import type { Envelope } from "@/envelope";
import { rpcObject } from "@/schema";
import type { ServerTransport } from "@/transport";

/** Who may call a method: anyone (with the reason written down), or senders that pass `test`. */
export type TrustPolicy<Sender> =
  | { readonly kind: "open"; readonly why: string }
  | {
      readonly kind: "require";
      readonly test: (sender: Sender) => boolean;
      readonly denial: string;
    };

export interface HandlerContext {
  /** Builds a typed failure; throwing it replies `{ ok: false, failure: { code, detail } }`. */
  readonly fail: (code: string, detail: string) => Error;
}

export interface Handler<Args, Reply, Sender> {
  /** The name of a policy in `ServeOptions.trust`. */
  readonly trust: string;
  readonly run: (
    args: Args,
    sender: Sender,
    context: HandlerContext
  ) => Reply | Promise<Reply>;
}

export interface ServeOptions<E extends AnyEdge, Sender> {
  readonly transport: ServerTransport<Sender>;
  readonly trust: Readonly<Record<string, TrustPolicy<Sender>>>;
  readonly handlers: {
    readonly [K in keyof E["methods"]]: Handler<
      ArgsOf<E["methods"][K]>,
      ReplyOf<E["methods"][K]>,
      Sender
    >;
  };
  /** Hears every denied call. */
  readonly report?: (denied: {
    readonly method: string;
    readonly trust: string;
  }) => void;
}

export interface EdgeServer<Events extends EventMap> {
  readonly emit: <K extends keyof Events & string>(
    event: K,
    payload: Events[K]
  ) => void;
  /** Removes every handler this server installed. */
  readonly dispose: () => void;
}

type Validated =
  | { readonly ok: true; readonly value: unknown }
  | ReturnType<typeof failed>;

const noArgsSchema = rpcObject({});

const context: HandlerContext = {
  fail: (code, detail) => new EdgeCallFailure(code, detail),
};

const isResult = (
  value: unknown
): value is StandardSchemaV1.Result<unknown> => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  if ("issues" in value && value.issues !== undefined) {
    return Array.isArray(value.issues) && value.issues.length > 0;
  }
  return "value" in value;
};

const pathText = (path: StandardSchemaV1.Issue["path"]): string =>
  (path ?? [])
    .map((segment) => {
      const key = typeof segment === "object" ? segment.key : segment;
      return typeof key === "number" ? `[${key}]` : `.${String(key)}`;
    })
    .join("");

const validate = async (
  method: string,
  schema: StandardSchemaV1,
  payload: unknown
): Promise<Validated> => {
  let result: unknown;
  try {
    result = await schema["~standard"].validate(payload);
  } catch {
    return failed(EDGE_VALIDATOR_FAILED, `${method}: the args validator threw`);
  }
  if (!isResult(result)) {
    return failed(
      EDGE_VALIDATOR_FAILED,
      `${method}: the args validator returned a malformed result`
    );
  }
  if (result.issues === undefined) {
    return { ok: true, value: result.value };
  }
  const [first] = result.issues;
  const more =
    result.issues.length > 1 ? ` (+${result.issues.length - 1} more)` : "";
  return failed(
    EDGE_INVALID_ARGS,
    `${method}: args${pathText(first?.path)}: ${first?.message ?? "invalid"}${more}`
  );
};

// A policy whose test throws denies: trust fails closed.
const admits = <Sender>(
  policy: TrustPolicy<Sender>,
  sender: Sender
): boolean => {
  if (policy.kind === "open") {
    return true;
  }
  try {
    return policy.test(sender);
  } catch {
    return false;
  }
};

/**
 * The server side of an edge: one handler per method that checks trust first, then validates the arguments
 * (undeclared fields are dropped), then runs the handler, and always answers with an envelope.
 */
export function serveEdge<E extends AnyEdge, Sender>(
  declaration: E,
  options: ServeOptions<E, Sender>
): EdgeServer<EventsOf<E>>;
export function serveEdge(
  declaration: AnyEdge,
  options: ServeOptions<AnyEdge, unknown>
): EdgeServer<EventMap> {
  const { edge, methods } = declaration;
  const { handlers, report, transport, trust } = options;
  const served = Object.entries(methods).map(([method, declared]) => {
    const handler = handlers[method];
    const policyName = handler?.trust ?? "<missing handler>";
    const policy = Object.hasOwn(trust, policyName)
      ? trust[policyName]
      : undefined;
    if (handler === undefined || policy === undefined) {
      throw new EdgeTrustPolicyMissingError(
        `serveEdge(${edge}): "${method}" names undeclared trust policy "${policyName}".`
      );
    }
    return {
      handler,
      method,
      policy,
      policyName,
      schema: declared.schema ?? noArgsSchema,
    };
  });

  const serve = async (
    call: (typeof served)[number],
    sender: unknown,
    payload: unknown
  ): Promise<Envelope<unknown>> => {
    const { handler, method, policy, policyName } = call;
    if (policy.kind === "require" && !admits(policy, sender)) {
      report?.({ method, trust: policyName });
      return failed(EDGE_UNTRUSTED_SENDER, policy.denial);
    }
    const args = await validate(method, call.schema, payload);
    if (!args.ok) {
      return args;
    }
    try {
      return {
        ok: true,
        value: await handler.run(args.value, sender, context),
      };
    } catch (error) {
      return error instanceof EdgeCallFailure
        ? failed(error.code, error.detail)
        : failed(EDGE_HANDLER_FAILED, messageOf(error));
    }
  };

  const probe = (payload: unknown): Envelope<true> => {
    if (typeof payload !== "string") {
      return failed(
        EDGE_INVALID_ARGS,
        "probe: the payload must be a method name."
      );
    }
    if (Object.hasOwn(methods, payload)) {
      return { ok: true, value: true };
    }
    return failed(
      EDGE_UNKNOWN_METHOD,
      `${payload}: the ${edge} edge does not serve this method.`
    );
  };

  const channels = served.map((call) => {
    const channel = methodChannel(edge, call.method);
    transport.handle(channel, (sender, payload) =>
      serve(call, sender, payload)
    );
    return channel;
  });
  transport.handle(probeChannel(edge), (_sender, payload) =>
    Promise.resolve(probe(payload))
  );

  const releaseDevtools = registerEdge({
    kind: "rpc-edge",
    methods: Object.keys(methods),
    name: edge,
    role: "serve",
  });

  return Object.freeze({
    dispose: () => {
      for (const channel of [...channels, probeChannel(edge)]) {
        transport.removeHandler(channel);
      }
      releaseDevtools?.();
    },
    emit: (event: string, payload: unknown) => {
      transport.broadcast(eventChannel(edge, event), payload);
    },
  });
}

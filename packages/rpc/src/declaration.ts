import type { StandardSchemaV1 } from "@standard-schema/spec";

import { RpcMethodDeclarationError } from "@/rpc-method-declaration-error";
import { isRpcValidator, rpcObject } from "@/schema";
import type { Fields, FieldsValue } from "@/schema";

/** What a `.noArgs` handler receives: the empty object the client sent. */
export type NoArgs = Readonly<Record<string, never>>;

/** Type-only facts of a method: handler args, the client's parameter list, and the reply. */
export interface MethodTypes<Args, Call extends unknown[], Reply> {
  readonly args: Args;
  readonly call: Call;
  readonly reply: Reply;
}

// Type-only facts ride on an optional "~types" key (the Standard Schema convention) and are read back with
// indexed access, never on unique symbols, so declaration files can name them and separately declared copies
// of these shapes relate structurally.
export interface MethodDeclaration<
  Args,
  Reply,
  Call extends unknown[] = [args: Args],
> {
  /** `null` for `.noArgs`; the server then accepts any object. */
  readonly schema: StandardSchemaV1<unknown, Args> | null;
  readonly nullableReply: boolean;
  /** Type-only: never present at runtime. */
  readonly "~types"?: MethodTypes<Args, Call, Reply>;
}

export type AnyMethod = MethodDeclaration<unknown, unknown, unknown[]>;

export interface MethodBuilder<Reply> {
  readonly noArgs: MethodDeclaration<NoArgs, Reply, []>;
  readonly args: {
    /** Fields built from the `rpc*` validators. */
    <const F extends Fields>(
      fields: F
    ): MethodDeclaration<FieldsValue<F>, Reply>;
    /** Any Standard Schema value (arktype, zod, valibot...). */
    <S extends StandardSchemaV1>(
      schema: S
    ): MethodDeclaration<StandardSchemaV1.InferOutput<S>, Reply>;
  };
}

export type EventMap = Readonly<Record<string, unknown>>;

/** Type-only event map carried by `rpcType<Events>()` and by edge declarations. */
export interface EventTypes<Events extends EventMap> {
  /** Type-only: never present at runtime. */
  readonly "~types"?: { readonly events: Events };
}

export interface EdgeDeclaration<
  Edge extends string,
  Methods extends Readonly<Record<string, AnyMethod>>,
  Events extends EventMap,
> extends EventTypes<Events> {
  readonly kind: "rpc-edge";
  readonly edge: Edge;
  readonly methods: Methods;
  readonly hasEvents: boolean;
}

export type AnyEdge = EdgeDeclaration<
  string,
  Readonly<Record<string, AnyMethod>>,
  EventMap
>;

const isStandardSchema = (input: unknown): input is StandardSchemaV1 => {
  if (
    (typeof input !== "object" && typeof input !== "function") ||
    input === null ||
    !("~standard" in input)
  ) {
    return false;
  }
  const standard = input["~standard"];
  return (
    typeof standard === "object" &&
    standard !== null &&
    "version" in standard &&
    standard.version === 1 &&
    "validate" in standard &&
    typeof standard.validate === "function"
  );
};

const checkedFields = (builder: string, fields: Fields): Fields => {
  for (const [name, field] of Object.entries(fields)) {
    if (!isRpcValidator(field)) {
      throw new RpcMethodDeclarationError(
        `${builder}().args: field "${name}" is not an rpc field validator`
      );
    }
  }
  return fields;
};

const methodBuilder = <Reply>(
  builder: string,
  nullableReply: boolean
): MethodBuilder<Reply> => {
  function args<const F extends Fields>(
    fields: F
  ): MethodDeclaration<FieldsValue<F>, Reply>;
  function args<S extends StandardSchemaV1>(
    schema: S
  ): MethodDeclaration<StandardSchemaV1.InferOutput<S>, Reply>;
  function args(
    input: Fields | StandardSchemaV1
  ): MethodDeclaration<unknown, Reply> {
    if (isStandardSchema(input)) {
      return Object.freeze({ nullableReply, schema: input });
    }
    if (
      typeof input !== "object" ||
      input === null ||
      Array.isArray(input) ||
      "~standard" in input
    ) {
      throw new RpcMethodDeclarationError(
        `${builder}().args: expected rpc field validators or a Standard Schema v1`
      );
    }
    return Object.freeze({
      nullableReply,
      schema: rpcObject(checkedFields(builder, input)),
    });
  }
  return Object.freeze({
    args,
    noArgs: Object.freeze({ nullableReply, schema: null }),
  });
};

/** A method replying `Reply`; declare its arguments with `.args(...)` or `.noArgs`. */
export const rpcMethod = <Reply = unknown>(): MethodBuilder<Reply> =>
  methodBuilder("rpcMethod", false);

/** A method whose reply may be `null`. */
export const rpcNullableMethod = <
  Reply = unknown,
>(): MethodBuilder<Reply | null> => methodBuilder("rpcNullableMethod", true);

const eventTypes = Object.freeze({});

/** Declares an edge's events as a type: `events: rpcType<{ page: Page }>()`. */
export const rpcType = <Events extends EventMap>(): EventTypes<Events> =>
  eventTypes;

/** A frozen edge declaration both sides share: `bridgeEdge` builds the client, `serveEdge` the server. */
export const declareRpcEdge = <
  const Edge extends string,
  const Methods extends Readonly<Record<string, AnyMethod>>,
  Events extends EventMap = Record<never, never>,
>(
  edge: Edge,
  options: { readonly methods: Methods; readonly events?: EventTypes<Events> }
): EdgeDeclaration<Edge, Methods, Events> =>
  Object.freeze({
    edge,
    hasEvents: options.events !== undefined,
    kind: "rpc-edge",
    methods: Object.freeze({ ...options.methods }),
  });

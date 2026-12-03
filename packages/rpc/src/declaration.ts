import type { StandardSchemaV1 } from "@standard-schema/spec";

import { RpcMethodDeclarationError } from "@/rpc-method-declaration-error";
import { isRpcValidator, rpcObject } from "@/schema";
import type { Fields, FieldsValue } from "@/schema";

declare const noArgsBrand: unique symbol;
/**
 * The argument type of a method declared with `.noArgs`: clients call it with nothing and send `{}`. A branded
 * interface rather than a bare `unique symbol`, so declaration files that export an edge can always name it.
 */
export interface NoArgs {
  readonly [noArgsBrand]: true;
}

declare const replyType: unique symbol;
declare const eventsType: unique symbol;

export interface MethodDeclaration<Args, Reply> {
  /** `null` for `.noArgs`; the server then accepts any object and passes `{}`-shaped args. */
  readonly schema: StandardSchemaV1<unknown, Args> | null;
  readonly nullableReply: boolean;
  /** Phantom: never present at runtime. */
  readonly [replyType]?: Reply;
}

export type AnyMethod = MethodDeclaration<unknown, unknown>;

export interface MethodBuilder<Reply> {
  readonly noArgs: MethodDeclaration<NoArgs, Reply>;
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

/** Phantom event map marker returned by `rpcType<Events>()`. */
export interface EventTypes<Events> {
  readonly [eventsType]?: Events;
}

export type EventMap = Readonly<Record<string, unknown>>;

export interface EdgeDeclaration<
  Edge extends string,
  Methods extends Readonly<Record<string, AnyMethod>>,
  Events extends EventMap,
> {
  readonly kind: "rpc-edge";
  readonly edge: Edge;
  readonly methods: Methods;
  readonly hasEvents: boolean;
  /** Phantom: never present at runtime. */
  readonly [eventsType]?: Events;
}

export type AnyEdge = EdgeDeclaration<
  string,
  Readonly<Record<string, AnyMethod>>,
  EventMap
>;

const isStandardSchema = (
  input: Fields | StandardSchemaV1
): input is StandardSchemaV1 => "~standard" in input;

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
    return Object.freeze({
      nullableReply,
      schema: isStandardSchema(input)
        ? input
        : rpcObject(checkedFields(builder, input)),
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

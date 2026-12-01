// The API surface the conformance suite drives, named as in research/01-dune-core.md sections 3.1 to 3.6.
// Both the original Dune (oracle) and our packages are adapted to this shape; tests only ever see this.
// Function members are property signatures, so parameters are checked contravariantly; the few constraints that
// must accept any element type (resources, families) are therefore structural instead of `Store<unknown>`.
import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { EffectCallback, ReactNode } from "react";

// ---- store core (3.1)

export type CommitKind = "default" | "transition";
export interface Commit {
  readonly kind: CommitKind;
  readonly version: number;
}
export type Unsubscribe = () => void;
export interface WriteOptions {
  readonly commit?: CommitKind;
}

export interface ReadableStore<T> {
  readonly name: string;
  readonly get: () => T;
  readonly version: () => number;
  /** Counts as an observer. */
  readonly subscribe: (listener: () => void) => Unsubscribe;
  /** Counts as an observer. */
  readonly subscribeCommits: (
    listener: (commit: Commit) => void
  ) => Unsubscribe;
}
export interface HoldableStore<T> extends ReadableStore<T> {
  /** Receives commits without counting as an observer. */
  readonly holdCommits: (listener: (commit: Commit) => void) => Unsubscribe;
  /** An observer without a listener. */
  readonly observeWork: () => Unsubscribe;
}
export interface Store<T> extends HoldableStore<T> {
  readonly set: (next: T, options?: WriteOptions) => void;
  readonly update: (next: (previous: T) => T, options?: WriteOptions) => void;
}
export interface DisposableStore<T> extends Store<T> {
  readonly dispose: () => void;
}

/** What `onObserved` hooks return: a cleanup, or nothing. */
export type ObservedCleanup = Unsubscribe | undefined;
export interface StoreOptions {
  readonly name?: string;
  /** Runs when the observer count goes from 0 to 1; its cleanup runs a microtask after it returns to 0. */
  readonly onObserved?: () => ObservedCleanup;
}
export interface DisposableStoreOptions extends StoreOptions {
  readonly onDispose: () => void;
}

export type Track = <U>(source: ReadableStore<U>) => U;
export interface DerivedSpec<T> {
  readonly name: string;
  readonly read: (get: Track) => T;
  readonly equals?: (previous: T, next: T) => boolean;
}
export interface DerivedStore<T> extends HoldableStore<T> {
  readonly dependencies: () => readonly string[];
  readonly dispose: () => void;
}

export type MeasureDetail =
  | {
      readonly kind: "publish";
      readonly store: string;
      readonly commit: CommitKind;
      readonly version: number;
      readonly listeners: number;
    }
  | {
      readonly kind: "rpc";
      readonly edge: string;
      readonly method: string;
      readonly ok: boolean;
      readonly failureCode: string | null;
    };
/** A sink for timing records (devtools measures). */
export interface Measures {
  readonly now: () => number;
  readonly record: (entry: {
    readonly startMs: number;
    readonly durationMs: number;
    readonly detail: MeasureDetail;
  }) => void;
}

/** Constructor of an error class, for `instanceof` checks. */
export type ErrorClass<E extends Error = Error> = abstract new (
  ...args: never[]
) => E;

// ---- resources (3.2)

export interface Failure {
  readonly code: string;
  readonly [field: string]: unknown;
}
export interface ClassifiedFailure extends Error {
  readonly failure: Failure;
}
export type ResourceSnapshot<T> =
  | { readonly status: "loading"; readonly previous?: T }
  | { readonly status: "ready"; readonly value: T }
  | {
      readonly status: "failed";
      readonly failure: Failure;
      readonly previous?: T;
    }
  | { readonly status: "empty" }
  | { readonly status: "unavailable"; readonly reason: string };
export type Settled<T> = Exclude<
  ResourceSnapshot<T>,
  { readonly status: "loading" }
>;

export interface Clock {
  readonly now: () => number;
  readonly monotonicNow: () => number;
  readonly schedule: (
    delayMs: number,
    run: () => void
  ) => { readonly dispose: () => void };
}

export interface ResourceSpec<T> extends StoreOptions {
  readonly read: (signal: AbortSignal) => Promise<T | null | undefined>;
  readonly freshMs?: number;
  readonly quietRevalidation?: {
    readonly isSameValue: (previous: T, next: T) => boolean;
  };
  readonly unavailableCodes?: readonly string[];
  readonly failurePolicy?: {
    readonly retain: (previous: T) => T | null | undefined;
  };
  readonly readObserver?: {
    readonly noteSuccess: () => void;
    readonly noteFailure: (failure: Failure) => void;
  };
  readonly clock?: Clock;
  /** Both default to "transition". */
  readonly commit?: {
    readonly settle?: CommitKind;
    readonly ingest?: CommitKind;
  };
  readonly onDispose?: () => void;
}
export type ResourcePromise<T> = PromiseLike<Settled<T>> & {
  readonly status?: "pending" | "fulfilled" | "rejected";
  readonly value?: Settled<T>;
};
export type WriteRun<T> = () =>
  | T
  | null
  | undefined
  | Promise<T | null | undefined>;
export interface ResourceStore<T> {
  readonly snapshots: HoldableStore<ResourceSnapshot<T>>;
  readonly promise: () => ResourcePromise<T>;
  readonly onSettle: (listener: (snapshot: Settled<T>) => void) => Unsubscribe;
  readonly load: () => Promise<void>;
  readonly refresh: () => Promise<void>;
  readonly heal: () => void;
  readonly expire: () => void;
  readonly write: (run: WriteRun<T>) => Promise<T | null | undefined>;
  readonly settleWrite: (run: WriteRun<T>) => Promise<void>;
  readonly ingest: (value: T | null | undefined) => void;
  readonly reset: () => void;
  readonly dispose: () => void;
}
/** Anything a binding treats as a resource: a snapshots store plus a Suspense promise. */
export interface ResourceLike<T> {
  readonly snapshots: ReadableStore<ResourceSnapshot<T>>;
  readonly promise: () => PromiseLike<unknown>;
}

// ---- families (3.3)

export interface MemberContext<K> {
  readonly key: K;
  readonly text: string;
}
export interface FamilySpec<K, M> {
  readonly create: (
    context: MemberContext<K> & { readonly seed?: unknown }
  ) => M;
  readonly key?: (key: K) => string;
  readonly keep?: (
    context: MemberContext<K> & { readonly member: M },
    collect: () => void
  ) => ObservedCleanup;
  readonly onObserved?: (
    context: MemberContext<K> & { readonly member: M }
  ) => ObservedCleanup;
}
export interface StoreFamily<K, M> {
  readonly kind: "store-family";
  readonly size: number;
  readonly has: (key: K) => boolean;
  readonly peek: (key: K) => M | null;
  readonly keys: () => readonly K[];
  readonly text: (key: K) => string;
  readonly inspect: () => readonly {
    readonly key: string;
    readonly name: string;
    readonly state: "live";
  }[];
}
export interface MemberOptions extends WriteOptions {
  readonly seed?: unknown;
}

// ---- registry (3.4)

export interface StoreDeclaration<Name extends string, Created> {
  readonly kind: "store";
  readonly name: Name;
  readonly dependencies: readonly string[];
  /** Phantom: never present at runtime. */
  readonly created?: Created;
}
export interface StoreRegistry {
  readonly get: <Created>(
    declaration: StoreDeclaration<string, Created>
  ) => Created;
  readonly dispose: () => void;
}
export interface DeclareStoreSpec<Name extends string, Ports, Created> {
  readonly name: Name;
  readonly dependencies: readonly string[];
  readonly create: (context: {
    readonly name: Name;
    readonly deps: Readonly<Record<string, unknown>>;
    readonly ports: Ports;
  }) => Created;
}

export interface CoreApi {
  readonly createStore: {
    <T>(initial: T, options: DisposableStoreOptions): DisposableStore<T>;
    <T>(initial: T, options?: StoreOptions): Store<T>;
  };
  readonly createDerivedStore: <T>(spec: DerivedSpec<T>) => DerivedStore<T>;
  readonly batch: <R>(run: () => R) => R;
  readonly contentEquals: (a: unknown, b: unknown) => boolean;
  readonly DerivedWriteError: ErrorClass;

  readonly createResourceStore: <T>(spec: ResourceSpec<T>) => ResourceStore<T>;
  readonly valueOf: <T>(snapshot: ResourceSnapshot<T>) => T | null;
  readonly ClassifiedFailure: new (
    failure: Failure,
    message?: string
  ) => ClassifiedFailure;

  readonly storeFamily: <K, M>(spec: FamilySpec<K, M>) => StoreFamily<K, M>;
  readonly memberOf: <K, M>(
    parent: Store<StoreFamily<K, M>>,
    key: K,
    options?: MemberOptions
  ) => M;
  readonly familyText: <K>(family: StoreFamily<K, unknown>, key: K) => string;

  readonly declareStore: <const Name extends string, Ports, Created>(
    spec: DeclareStoreSpec<Name, Ports, Created>
  ) => StoreDeclaration<Name, Created>;
  readonly createStores: <Ports>(
    declarations: readonly StoreDeclaration<string, unknown>[],
    ports: Ports,
    options?: { readonly measures?: Measures }
  ) => StoreRegistry;
  readonly StoreGraphError: ErrorClass;
}

// ---- React binding (3.4)

/** What a binding source reads as: a resource reads as its settled snapshot. */
export type SourceValue<Source> =
  Source extends StoreDeclaration<string, infer Created>
    ? SourceValue<Created>
    : Source extends ResourceLike<infer T>
      ? Settled<T>
      : Source extends ReadableStore<infer T>
        ? T
        : Source extends { readonly value: ReadableStore<infer T> }
          ? T
          : never;
export type StoreSource =
  | StoreDeclaration<string, unknown>
  | ReadableStore<unknown>
  | ResourceLike<unknown>
  | { readonly value: ReadableStore<unknown> };

interface FamilyLike {
  readonly kind: "store-family";
}
type MemberOf<Family> = Family extends {
  readonly peek: (key: never) => infer M;
}
  ? Exclude<M, null>
  : never;
type FamilyMember<Parent> =
  Parent extends StoreDeclaration<string, infer Created>
    ? FamilyMember<Created>
    : Parent extends ReadableStore<infer Family>
      ? MemberOf<Family>
      : Parent extends { readonly value: ReadableStore<infer Family> }
        ? MemberOf<Family>
        : never;
export type FamilyParent =
  | StoreDeclaration<string, unknown>
  | ReadableStore<FamilyLike>
  | { readonly value: ReadableStore<FamilyLike> };

export interface ReactApi {
  readonly StoresProvider: (props: {
    readonly stores: StoreRegistry;
    readonly children?: ReactNode;
  }) => ReactNode;
  readonly useStoreHandle: <Created>(
    declaration: StoreDeclaration<string, Created>
  ) => Created;
  readonly useStoreValue: <
    Source extends StoreSource,
    Selected = SourceValue<Source>,
  >(
    source: Source,
    selector?: (value: SourceValue<Source>) => Selected,
    equals?: (a: Selected, b: Selected) => boolean
  ) => Selected;
  readonly useMemberValue: <
    Parent extends FamilyParent,
    Selected = SourceValue<FamilyMember<Parent>>,
  >(
    parent: Parent,
    key: unknown,
    selector?: (value: SourceValue<FamilyMember<Parent>>) => Selected,
    equals?: (a: Selected, b: Selected) => boolean
  ) => Selected | null;
  readonly StoresProviderMissingError: ErrorClass;
  /** A stable function that always calls the latest committed `fn` (not callable during render). */
  readonly useCommittedCallback: <Args extends unknown[], Result>(
    fn: (...args: Args) => Result
  ) => (...args: Args) => Result;
  /** `useEffect(effect, [effect])`: couples to an external system for as long as the effect identity holds. */
  readonly useExternalCoupling: (effect: EffectCallback) => void;
  /** `useLayoutEffect(effect, [effect])`: like useExternalCoupling, but before paint and only while visible. */
  readonly useVisibleCoupling: (effect: EffectCallback) => void;
  /** Runs `fn` after every commit of the calling component. */
  readonly useRenderCommitted: (fn: () => void) => void;
}

// ---- RPC edge contract (2.9, 3.6)

export type Envelope<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly failure: { readonly code: string; readonly detail: string };
    };

export type IssuePath = readonly (string | number)[];
export type CheckResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly path: IssuePath;
      readonly expected: string;
      readonly received: string;
    };
export interface Validator<T> extends StandardSchemaV1<unknown, T> {
  readonly expects: string;
  readonly check: (value: unknown, path: IssuePath) => CheckResult<T>;
}
export interface OptionalValidator<T> extends Validator<T> {
  readonly optional: true;
}
export type Fields = Readonly<Record<string, Validator<unknown>>>;
type Simplify<T> = { [K in keyof T]: T[K] };
export type FieldsValue<F extends Fields> = Simplify<
  {
    readonly [
      K in keyof F as F[K] extends OptionalValidator<unknown> ? never : K
    ]: StandardSchemaV1.InferOutput<F[K]>;
  } & {
    readonly [
      K in keyof F as F[K] extends OptionalValidator<unknown> ? K : never
    ]?: StandardSchemaV1.InferOutput<F[K]>;
  }
>;
export interface ObjectValidator<F extends Fields> extends Validator<
  FieldsValue<F>
> {
  readonly fields: Readonly<F>;
}

declare const noArgs: unique symbol;
/** The argument type of a method declared with `.noArgs`. */
export type NoArgs = typeof noArgs;
declare const replyType: unique symbol;
declare const eventsType: unique symbol;
export interface MethodDeclaration<Args, Reply> {
  readonly schema: StandardSchemaV1<unknown, Args> | null;
  readonly nullableReply: boolean;
  /** Phantom: never present at runtime. */
  readonly [replyType]?: Reply;
}
export type AnyMethod = MethodDeclaration<unknown, unknown>;
export interface MethodBuilder<Reply> {
  readonly noArgs: MethodDeclaration<NoArgs, Reply>;
  readonly args: {
    <const F extends Fields>(
      fields: F
    ): MethodDeclaration<FieldsValue<F>, Reply>;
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

type ArgsOf<M> =
  M extends MethodDeclaration<infer Args, unknown> ? Args : never;
type ReplyOf<M> =
  M extends MethodDeclaration<unknown, infer Reply> ? Reply : never;
type MethodsOf<E> =
  E extends EdgeDeclaration<string, infer Methods, EventMap> ? Methods : never;
type EventsOf<E> =
  E extends EdgeDeclaration<
    string,
    Readonly<Record<string, AnyMethod>>,
    infer Events
  >
    ? Events
    : never;
type ClientMethod<M> = [ArgsOf<M>] extends [NoArgs]
  ? () => Promise<ReplyOf<M>>
  : (args: ArgsOf<M>) => Promise<ReplyOf<M>>;
export type EventHandlers<Events extends EventMap> = {
  readonly [K in keyof Events]?: (payload: Events[K]) => void;
};
/** Methods call the edge; edges declared with events also get `subscribe(handlers) => unsubscribe`. */
export type EdgeClient<E extends AnyEdge> = {
  readonly [K in keyof MethodsOf<E>]: ClientMethod<MethodsOf<E>[K]>;
} & ([keyof EventsOf<E>] extends [never]
  ? unknown
  : {
      readonly subscribe: (handlers: EventHandlers<EventsOf<E>>) => Unsubscribe;
    });

export interface ClientTransport {
  readonly invoke: (channel: string, payload: unknown) => Promise<unknown>;
  readonly on: (
    channel: string,
    listener: (payload: unknown) => void
  ) => Unsubscribe;
}
export interface ServerTransport<Sender> {
  readonly handle: (
    channel: string,
    run: (sender: Sender, payload: unknown) => Promise<Envelope<unknown>>
  ) => void;
  readonly removeHandler: (channel: string) => void;
  readonly broadcast: (channel: string, payload: unknown) => void;
}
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
export interface ServeOptions<E extends AnyEdge, Sender> {
  readonly transport: ServerTransport<Sender>;
  readonly trust: Readonly<Record<string, TrustPolicy<Sender>>>;
  readonly handlers: {
    readonly [K in keyof MethodsOf<E>]: {
      readonly trust: string;
      readonly run: (
        args: ArgsOf<MethodsOf<E>[K]>,
        sender: Sender,
        context: HandlerContext
      ) => ReplyOf<MethodsOf<E>[K]> | Promise<ReplyOf<MethodsOf<E>[K]>>;
    };
  };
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
  readonly dispose: () => void;
}
export interface EdgeCallFailure extends Error {
  readonly code: string;
  readonly detail: string;
}

export interface RpcApi {
  readonly declareRpcEdge: <
    const Edge extends string,
    const Methods extends Readonly<Record<string, AnyMethod>>,
    Events extends EventMap = Record<never, never>,
  >(
    edge: Edge,
    options: { readonly methods: Methods; readonly events?: EventTypes<Events> }
  ) => EdgeDeclaration<Edge, Methods, Events>;
  readonly rpcMethod: <Reply = unknown>() => MethodBuilder<Reply>;
  readonly rpcNullableMethod: <
    Reply = unknown,
  >() => MethodBuilder<Reply | null>;
  readonly rpcType: <Events extends EventMap>() => EventTypes<Events>;

  readonly rpcString: () => Validator<string>;
  readonly rpcNumber: () => Validator<number>;
  readonly rpcBoolean: () => Validator<boolean>;
  readonly rpcLiteral: <const L extends string | number | boolean | null>(
    literal: L
  ) => Validator<L>;
  readonly rpcOptional: <T>(member: Validator<T>) => OptionalValidator<T>;
  readonly rpcNullable: <T>(member: Validator<T>) => Validator<T | null>;
  readonly rpcUnion: <const Members extends readonly Validator<unknown>[]>(
    ...members: Members
  ) => Validator<StandardSchemaV1.InferOutput<Members[number]>>;
  readonly rpcArray: <T>(member: Validator<T>) => Validator<T[]>;
  readonly rpcObject: <const F extends Fields>(fields: F) => ObjectValidator<F>;
  readonly rpcRecord: <T>(value: Validator<T>) => Validator<Record<string, T>>;
  readonly rpcBytes: () => Validator<Uint8Array>;
  readonly rpcUnknown: () => Validator<unknown>;

  readonly methodChannel: (edge: string, method: string) => string;
  readonly eventChannel: (edge: string, event: string) => string;
  readonly probeChannel: (edge: string) => string;

  readonly bridgeEdge: <E extends AnyEdge>(
    declaration: E,
    transport: ClientTransport,
    options?: { readonly measures?: Measures }
  ) => EdgeClient<E>;
  readonly serveEdge: <E extends AnyEdge, Sender>(
    declaration: E,
    options: ServeOptions<E, Sender>
  ) => EdgeServer<EventsOf<E>>;
  readonly EdgeCallFailure: ErrorClass<EdgeCallFailure>;
}

export interface Implementation {
  readonly name: "original" | "ours";
  readonly core: CoreApi;
  readonly react: ReactApi;
  readonly rpc: RpcApi;
}

import type {
  AnyEdge,
  AnyMethod,
  EdgeDeclaration,
  EventMap,
  MethodDeclaration,
  NoArgs,
} from "@/declaration";
import type { Unsubscribe } from "@/transport";

export type ArgsOf<M> =
  M extends MethodDeclaration<infer Args, unknown> ? Args : never;
export type ReplyOf<M> =
  M extends MethodDeclaration<unknown, infer Reply> ? Reply : never;
export type MethodsOf<E> =
  E extends EdgeDeclaration<string, infer Methods, EventMap> ? Methods : never;
export type EventsOf<E> =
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

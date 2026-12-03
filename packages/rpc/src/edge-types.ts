import type { AnyEdge, AnyMethod, EventMap } from "@/declaration";
import type { Unsubscribe } from "@/transport";

export type ArgsOf<M extends AnyMethod> = NonNullable<M["~types"]>["args"];
export type CallOf<M extends AnyMethod> = NonNullable<M["~types"]>["call"];
export type ReplyOf<M extends AnyMethod> = NonNullable<M["~types"]>["reply"];
export type EventsOf<E extends AnyEdge> = NonNullable<E["~types"]>["events"];

export type EventHandlers<Events extends EventMap> = {
  readonly [K in keyof Events]?: (payload: Events[K]) => void;
};

/** Methods call the edge; edges declared with events also get `subscribe(handlers) => unsubscribe`. */
export type EdgeClient<E extends AnyEdge> = {
  readonly [K in keyof E["methods"]]: (
    ...args: CallOf<E["methods"][K]>
  ) => Promise<ReplyOf<E["methods"][K]>>;
} & ([keyof EventsOf<E>] extends [never]
  ? unknown
  : {
      readonly subscribe: (handlers: EventHandlers<EventsOf<E>>) => Unsubscribe;
    });

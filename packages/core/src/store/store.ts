import { registerDevtools } from "@/devtools/hook";
import { DisposableSourceStore } from "@/store/disposable-store";
import { Observation } from "@/store/observation";
import { SourceStore } from "@/store/source-store";
import type {
  DisposableStore,
  DisposableStoreOptions,
  Store,
  StoreOptions,
  Unsubscribe,
} from "@/store/types";

const observationFor = (options: StoreOptions): Observation | null =>
  options.onObserved === undefined ? null : new Observation(options.onObserved);

/** A store holding `initial`. Passing `onDispose` adds `dispose()`. */
export function createStore<T>(
  initial: T,
  options: DisposableStoreOptions
): DisposableStore<T>;
export function createStore<T>(initial: T, options?: StoreOptions): Store<T>;
export function createStore<T>(
  initial: T,
  options: StoreOptions & { readonly onDispose?: () => void } = {}
): Store<T> {
  const name = options.name ?? "unnamed";
  const observation = observationFor(options);
  const { onDispose } = options;
  let release: Unsubscribe | null = null;
  const store =
    onDispose === undefined
      ? new SourceStore(initial, name, observation)
      : new DisposableSourceStore(initial, name, observation, () => {
          release?.();
          onDispose.call(options);
        });
  if (options.name !== undefined) {
    release = registerDevtools(() => ({
      family: "named",
      kind: "store",
      name,
      store,
      subscribers: () => store.subscribers(),
    }));
  }
  return store;
}

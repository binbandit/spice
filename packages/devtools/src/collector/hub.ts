import type { Commit, HoldableStore, Unsubscribe } from "@dune/core";

// The hook `@dune/core` looks for, plus the hub behind it that remembers live targets until a collector attaches.
import { hookGlobal, hubSymbolKey } from "@/brand";
import { asKnownTarget } from "@/collector/targets";
import type { KnownTarget } from "@/collector/targets";
import type { HookMode } from "@/protocol";

export interface HubListener {
  readonly added: (id: number, target: KnownTarget) => void;
  readonly removed: (id: number) => void;
}

export interface DevtoolsHub {
  readonly mode: HookMode;
  /** Replays the live targets to `listener`, then reports every later registration and release. */
  readonly attach: (listener: HubListener) => Unsubscribe;
  /**
   * Hears target `id`'s commits through one shared `holdCommits`, however many collectors listen. Core counts that
   * hold as a subscriber, so a collector subtracts exactly one while `isTapped`.
   */
  readonly tapCommits: (
    id: number,
    store: HoldableStore<unknown>,
    listener: (commit: Commit) => void
  ) => Unsubscribe;
  readonly isTapped: (id: number) => boolean;
}

const hookKey = hookGlobal;
const hubKey = Symbol.for(hubSymbolKey);

interface Hook {
  readonly version: 1;
  readonly register: (target: unknown) => Unsubscribe;
  readonly [hubKey]: DevtoolsHub;
}

const isRecord = (value: unknown): value is Record<PropertyKey, unknown> =>
  typeof value === "object" && value !== null;

const existingHook = (): unknown => Reflect.get(globalThis, hookKey);

const hubOf = (hook: unknown): DevtoolsHub | null => {
  if (!isRecord(hook)) {
    return null;
  }
  const hub = hook[hubKey];
  return isRecord(hub) ? (hub as unknown as DevtoolsHub) : null;
};

// Another tool's hook keeps receiving every target; ours sits in front of it.
const foreignRegister = (
  hook: unknown
): ((target: unknown) => unknown) | null => {
  if (!isRecord(hook) || typeof hook.register !== "function") {
    return null;
  }
  const { register } = hook;
  return (target) => Reflect.apply(register, hook, [target]);
};

const install = (mode: HookMode): DevtoolsHub => {
  const previous = existingHook();
  const forward = foreignRegister(previous);
  const live = new Map<number, KnownTarget>();
  const listeners = new Set<HubListener>();
  let nextId = 0;

  const taps = new Map<
    number,
    {
      readonly release: Unsubscribe;
      readonly listeners: Set<(commit: Commit) => void>;
    }
  >();

  const hub: DevtoolsHub = {
    isTapped: (id) => taps.has(id),
    tapCommits: (id, store, listener) => {
      let tap = taps.get(id);
      if (tap === undefined) {
        const fanOut = new Set<(commit: Commit) => void>();
        const hold = store.holdCommits((commit) => {
          for (const each of fanOut) {
            each(commit);
          }
        });
        tap = { listeners: fanOut, release: hold };
        taps.set(id, tap);
      }
      const { listeners: tapListeners, release } = tap;
      tapListeners.add(listener);
      return () => {
        tapListeners.delete(listener);
        if (tapListeners.size === 0 && taps.get(id)?.release === release) {
          taps.delete(id);
          release();
        }
      };
    },
    attach: (listener) => {
      listeners.add(listener);
      for (const [id, target] of live) {
        listener.added(id, target);
      }
      return () => {
        listeners.delete(listener);
      };
    },
    mode,
  };

  const register = (target: unknown): Unsubscribe => {
    const forwarded = forward?.(target);
    const releaseForwarded = () => {
      if (typeof forwarded === "function") {
        forwarded();
      }
    };
    const known = asKnownTarget(target);
    if (known === null) {
      return releaseForwarded;
    }
    nextId += 1;
    const id = nextId;
    live.set(id, known);
    for (const listener of listeners) {
      listener.added(id, known);
    }
    return () => {
      releaseForwarded();
      if (live.delete(id)) {
        for (const listener of listeners) {
          listener.removed(id);
        }
      }
    };
  };

  const hook: Hook = { [hubKey]: hub, register, version: 1 };
  Reflect.set(globalThis, hookKey, hook);
  return hub;
};

/**
 * Installs the hook before the app creates its stores (import `@dune/devtools/install` first). Idempotent.
 */
export const installDevtoolsHook = (): DevtoolsHub =>
  hubOf(existingHook()) ?? install("early");

/** The installed hub, or a new one in `late` mode: stores created before now are invisible to it. */
export const attachDevtoolsHook = (): DevtoolsHub =>
  hubOf(existingHook()) ?? install("late");

/** Removes our hook (tests, teardown). A foreign hook we sat in front of is not restored. */
export const uninstallDevtoolsHook = (): void => {
  if (hubOf(existingHook()) !== null) {
    Reflect.deleteProperty(globalThis, hookKey);
  }
};

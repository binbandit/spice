import type { DevtoolsTarget, Unsubscribe } from "@usespice/core";

// The hook `@usespice/core` looks for, plus the hub behind it that remembers live targets until a collector attaches.
import { hookGlobal, hubSymbolKey } from "@/brand";
import { asDevtoolsTarget } from "@/collector/targets";
import type { HookMode } from "@/protocol";

export interface HubListener {
  readonly added: (id: number, target: DevtoolsTarget) => void;
  readonly removed: (id: number) => void;
}

export type TapKey = number | `${string}:${number}`;

export interface DevtoolsHub {
  readonly mode: HookMode;
  /** Replays the live targets to `listener`, then reports every later registration and release. */
  readonly attach: (listener: HubListener) => Unsubscribe;
  /**
   * Shares one upstream watch (`start`) among every collector that listens, so devtools add one listener however
   * many panels are open. `key` is a target id, or a string for a target's second stream (`renders:<id>`). Core
   * counts a store's `holdCommits` as a subscriber, so a collector subtracts exactly one while `isTapped`.
   */
  readonly tap: <Event>(
    key: TapKey,
    start: (emit: (event: Event) => void) => Unsubscribe,
    listener: (event: Event) => void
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
  const live = new Map<number, DevtoolsTarget>();
  const listeners = new Set<HubListener>();
  let nextId = 0;

  interface Tap {
    readonly release: Unsubscribe;
    readonly listeners: Set<(event: unknown) => void>;
  }
  const taps = new Map<TapKey, Tap>();

  const hub: DevtoolsHub = {
    isTapped: (id) => taps.has(id),
    tap: <Event>(
      key: TapKey,
      start: (emit: (event: Event) => void) => Unsubscribe,
      listener: (event: Event) => void
    ) => {
      let tap = taps.get(key);
      if (tap === undefined) {
        const fanOut = new Set<(event: unknown) => void>();
        const release = start((event) => {
          for (const each of fanOut) {
            each(event);
          }
        });
        tap = { listeners: fanOut, release };
        taps.set(key, tap);
      }
      // One key always taps with the same `start`, so its listeners all take the same event type.
      const shared = listener as (event: unknown) => void;
      const { listeners: tapListeners, release } = tap;
      tapListeners.add(shared);
      return () => {
        tapListeners.delete(shared);
        if (tapListeners.size === 0 && taps.get(key)?.release === release) {
          taps.delete(key);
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
    const known = asDevtoolsTarget(target);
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
 * Installs the hook before the app creates its stores (import `@usespice/devtools/install` first). Idempotent.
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

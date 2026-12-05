import { createStore } from "@usespice/core";
import type { Store } from "@usespice/core";
import type { Clock, Disposable } from "@usespice/scheduling";

import type { KeepPolicy } from "@/catalog/surfaces";

interface Presence {
  active: number;
  total: number;
}

interface Kept {
  readonly text: string;
  readonly expiry: Disposable | null;
}

const noTexts: readonly string[] = Object.freeze([]);

/**
 * One slot's keep-alive. Tiles are present (mounted) and active or not; a tile shown and then hidden is kept
 * mounted (most recently hidden first) up to `max`, each for at most `idleMs`. A tile hidden without ever being
 * shown is not kept. Without a policy every hidden tile is kept.
 */
export class SlotKeep {
  readonly mounted: Store<readonly string[]>;
  readonly #policy: KeepPolicy;
  readonly #clock: Clock;
  readonly #presence = new Map<string, Presence>();
  readonly #shown = new Set<string>();
  #kept: readonly Kept[] = [];
  #visible = true;

  constructor(name: string, policy: KeepPolicy, clock: Clock) {
    this.mounted = createStore<readonly string[]>(noTexts, { name });
    this.#policy = policy;
    this.#clock = clock;
  }

  /**
   * Counts one mounted tile of `text` until the returned release. Releases settle a microtask later: React tears
   * down an effect and sets it up again in one commit when `active` flips, and that must read as a flip, not as
   * the tile leaving.
   */
  present(text: string, active: boolean): () => void {
    const presence = this.#presence.get(text) ?? { active: 0, total: 0 };
    presence.total += 1;
    presence.active += active ? 1 : 0;
    this.#presence.set(text, presence);
    this.#settle(text);
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      presence.total -= 1;
      presence.active -= active ? 1 : 0;
      queueMicrotask(() => this.#settle(text));
    };
  }

  setVisible(visible: boolean): void {
    if (visible === this.#visible) {
      return;
    }
    this.#visible = visible;
    for (const text of this.#presence.keys()) {
      this.#settle(text);
    }
  }

  #settle(text: string): void {
    const presence = this.#presence.get(text);
    const showing = this.#visible && (presence?.active ?? 0) > 0;
    if (showing) {
      this.#shown.add(text);
      this.#unkeep(text);
    } else if (this.#shown.delete(text) && (presence?.total ?? 0) > 0) {
      this.#keep(text);
    } else if ((presence?.total ?? 0) === 0) {
      this.#presence.delete(text);
      this.#unkeep(text);
    }
    this.#publish();
  }

  #keep(text: string): void {
    this.#unkeep(text);
    const { idleMs, max } = this.#policy;
    const expiry =
      idleMs === undefined
        ? null
        : this.#clock.schedule(idleMs, () => {
            this.#unkeep(text);
            this.#publish();
          });
    const kept = [{ expiry, text }, ...this.#kept];
    const limit = max ?? kept.length;
    for (const dropped of kept.slice(limit)) {
      dropped.expiry?.dispose();
    }
    this.#kept = kept.slice(0, limit);
  }

  #unkeep(text: string): void {
    const found = this.#kept.find((kept) => kept.text === text);
    if (found !== undefined) {
      found.expiry?.dispose();
      this.#kept = this.#kept.filter((kept) => kept !== found);
    }
  }

  #publish(): void {
    const next = [...this.#shown, ...this.#kept.map((kept) => kept.text)];
    const previous = this.mounted.get();
    if (
      next.length !== previous.length ||
      next.some((text, index) => text !== previous[index])
    ) {
      this.mounted.set(next);
    }
  }
}

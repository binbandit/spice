import { createStore } from "@usespice/core";
import type { ReadableStore } from "@usespice/core";
import type { Clock } from "@usespice/scheduling";

import { keepOf } from "@/catalog/surfaces";
import type { KeepPolicy, Surfaces } from "@/catalog/surfaces";
import { SlotKeep } from "@/tiles/slot-keep";

const unlimited: KeepPolicy = Object.freeze({});

const ignore = (): undefined => undefined;

/** Keep-alive per slot. Only slots declared with `keep` ever unmount a hidden tile. */
export class KeepAlive {
  readonly #slots = new Map<string, SlotKeep>();
  readonly #limited = new Set<string>();
  // Tiles rendered outside any slot: nothing tracks them, so this never changes.
  readonly #none: ReadableStore<readonly string[]>;

  constructor(
    surfaces: Surfaces,
    clock: Clock,
    storeName: (slot: string) => string
  ) {
    this.#none = createStore<readonly string[]>(Object.freeze([]), {
      name: storeName("none"),
    });
    for (const slot of Object.keys(surfaces)) {
      const policy = keepOf(surfaces, slot);
      if (policy !== null) {
        this.#limited.add(slot);
      }
      this.#slots.set(
        slot,
        new SlotKeep(storeName(slot), policy ?? unlimited, clock)
      );
    }
  }

  /** The tile texts `slot` keeps mounted: the shown ones, then the kept ones. */
  mounted(slot: string | null): ReadableStore<readonly string[]> {
    return (
      (slot === null ? undefined : this.#slots.get(slot)?.mounted) ?? this.#none
    );
  }

  /** Whether `slot` unmounts hidden tiles past its policy (slots without `keep` never do). */
  limits(slot: string | null): boolean {
    return slot !== null && this.#limited.has(slot);
  }

  /** Counts a mounted tile until the returned release. */
  present(slot: string | null, text: string, active: boolean): () => void {
    const keep = slot === null ? undefined : this.#slots.get(slot);
    return keep === undefined ? ignore : keep.present(text, active);
  }

  setVisible(slot: string, visible: boolean): void {
    this.#slots.get(slot)?.setVisible(visible);
  }
}

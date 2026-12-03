import type { Measures } from "@/devtools/measures";
import type {
  FamilyHost,
  MemberEntry,
  MemberOptions,
  StoreFamily,
} from "@/store/family/types";
import type { Store } from "@/store/types";

/**
 * Members share one table; a snapshot sees the live members created before it (sequence below its limit). Every
 * read, `size` included, goes through that one view, so a snapshot always agrees with itself.
 */
export class Membership<K, M> implements StoreFamily<K, M> {
  readonly kind = "store-family";
  readonly #table: FamilyHost<K, M>;
  readonly #limit: number;

  constructor(table: FamilyHost<K, M>, limit: number) {
    this.#table = table;
    this.#limit = limit;
    Object.freeze(this);
  }

  // The latest snapshot sees every live member, which the table already counts.
  get size(): number {
    return this === this.#table.latest
      ? this.#table.members.size
      : this.keys().length;
  }

  readonly has = (key: K): boolean => this.#visible(key) !== null;

  readonly peek = (key: K): M | null => this.#visible(key)?.view ?? null;

  readonly keys = (): readonly K[] =>
    Array.from(this.#visibleMembers(), (member) => member.key);

  readonly text = (key: K): string => this.#table.textOf(key);

  readonly inspect = () =>
    Array.from(this.#visibleMembers(), (member) => ({
      key: member.text,
      name: member.name,
      state: "live" as const,
    }));

  memberOf(
    parent: Store<StoreFamily<K, M>>,
    key: K,
    options: MemberOptions | undefined
  ): M {
    return this.#table.memberOf(this, parent, key, options);
  }

  /** Creates the member as a transition when this snapshot is current and lacks it; never throws on staleness. */
  ensure(parent: Store<StoreFamily<K, M>>, key: K): void {
    const table = this.#table;
    if (this === table.latest && !table.members.has(table.textOf(key))) {
      table.memberOf(this, parent, key, { commit: "transition" });
    }
  }

  attachMeasures(measures: Measures): void {
    this.#table.attachMeasures(measures);
  }

  dispose(): void {
    this.#table.dispose();
  }

  *#visibleMembers(): Generator<MemberEntry<K, M>> {
    for (const member of this.#table.members.values()) {
      if (member.sequence < this.#limit) {
        yield member;
      }
    }
  }

  #visible(key: K): MemberEntry<K, M> | null {
    const member = this.#table.members.get(this.#table.textOf(key));
    return member !== undefined && member.sequence < this.#limit
      ? member
      : null;
  }
}

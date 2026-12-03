import type { Measures } from "@/devtools/measures";
import { Member } from "@/store/family/member";
import { Membership } from "@/store/family/membership";
import type {
  FamilyHost,
  FamilySpec,
  MemberHost,
  MemberOptions,
  StoreFamily,
} from "@/store/family/types";
import type { Store } from "@/store/types";

/** The members of one family, shared by all of its membership snapshots. */
export class FamilyTable<K, M> implements FamilyHost<K, M>, MemberHost<K, M> {
  readonly spec: FamilySpec<K, M>;
  readonly members = new Map<string, Member<K, M>>();
  latest: Membership<K, M>;
  #parent: Store<StoreFamily<K, M>> | null = null;
  #measures: Measures | null = null;
  #sequence = 0;

  constructor(spec: FamilySpec<K, M>) {
    this.spec = spec;
    this.latest = new Membership(this, 0, 0);
  }

  get name(): string {
    return this.#parent?.name ?? "family";
  }

  textOf(key: K): string {
    if (this.spec.key !== undefined) {
      return this.spec.key(key);
    }
    if (typeof key === "string") {
      return key;
    }
    if (typeof key === "number") {
      return String(key);
    }
    throw new TypeError(
      "storeFamily needs a key function for keys that are not strings or numbers: storeFamily({ key, create })"
    );
  }

  memberOf(
    snapshot: StoreFamily<K, M>,
    parent: Store<StoreFamily<K, M>>,
    key: K,
    options: MemberOptions | undefined
  ): M {
    const text = this.textOf(key);
    if (snapshot !== this.latest) {
      throw new Error(
        `memberOf(${JSON.stringify(text)}) read a membership snapshot that is not the family's latest; "${parent.name}" was set to an older snapshot`
      );
    }
    const existing = this.members.get(text);
    if (existing !== undefined) {
      return existing.view;
    }
    this.#parent ??= parent;
    const member = new Member(this, key, text, this.#sequence, options?.seed);
    this.#sequence += 1;
    if (this.#measures !== null) {
      member.attach(this.#measures);
    }
    this.members.set(text, member);
    parent.set(this.#advance(), options);
    if (!member.start()) {
      throw new Error(
        `memberOf(${JSON.stringify(text)}) built a member that the family's keep collected before memberOf returned; keep must not collect a member in the call that hands it over`
      );
    }
    return member.view;
  }

  forget(text: string): void {
    this.members.delete(text);
    this.#parent?.set(this.#advance(), { commit: "transition" });
  }

  attachMeasures(measures: Measures): void {
    this.#measures = measures;
    for (const member of this.members.values()) {
      member.attach(measures);
    }
  }

  /** Disposes every member, newest first, and rethrows the first failure after trying them all. */
  dispose(): void {
    const members = [...this.members.values()].toReversed();
    this.members.clear();
    let failure: { readonly error: unknown } | null = null;
    for (const member of members) {
      try {
        member.dispose();
      } catch (error) {
        failure ??= { error };
      }
    }
    if (failure !== null) {
      throw failure.error;
    }
  }

  #advance(): Membership<K, M> {
    this.latest = new Membership(this, this.#sequence, this.members.size);
    return this.latest;
  }
}

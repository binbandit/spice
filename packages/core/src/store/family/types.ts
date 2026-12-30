import type { Measures } from "@/devtools/measures";
import type { ObservedCleanup, Store, WriteOptions } from "@/store/types";

export interface MemberContext<K> {
  readonly key: K;
  readonly text: string;
}

export interface FamilySpec<K, M> {
  /** Builds a member: a store, a resource store, or any object. */
  readonly create: (
    context: MemberContext<K> & { readonly seed?: unknown }
  ) => M;
  /** Key text; required unless keys are strings or numbers. */
  readonly key?: (key: K) => string;
  /**
   * Asked each time a member becomes unheld (and right after creation): call `collect` when it should go, and
   * return a cancel, which runs once: when it is held again, collected or disposed. Without `keep`, members live
   * until the family is disposed.
   */
  readonly keep?: (
    context: MemberContext<K> & { readonly member: M },
    collect: () => void
  ) => ObservedCleanup;
  /** Runs on a member's first observer; its cleanup runs a microtask after the last one leaves. */
  readonly onObserved?: (
    context: MemberContext<K> & { readonly member: M }
  ) => ObservedCleanup;
}

/**
 * A membership snapshot, the value of the store that holds the family: the members created before it that are
 * still live. An older snapshot never gains members, and a collected member leaves every snapshot.
 */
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

/** What a member needs from its family. */
export interface MemberHost<K, M> {
  readonly spec: FamilySpec<K, M>;
  readonly name: string;
  /** Drops a collected member and republishes the parent as a transition. */
  readonly forget: (text: string) => void;
}

/** A live member as the membership snapshots see it. */
export interface MemberEntry<K, M> {
  readonly key: K;
  readonly text: string;
  readonly sequence: number;
  readonly name: string;
  readonly view: M;
}

/** What a membership snapshot needs from its family. */
export interface FamilyHost<K, M> {
  readonly members: ReadonlyMap<string, MemberEntry<K, M>>;
  readonly latest: StoreFamily<K, M>;
  readonly textOf: (key: K) => string;
  readonly memberOf: (
    snapshot: StoreFamily<K, M>,
    parent: Store<StoreFamily<K, M>>,
    key: K,
    options: MemberOptions | undefined
  ) => M;
  readonly attachMeasures: (measures: Measures) => void;
  readonly dispose: () => void;
}

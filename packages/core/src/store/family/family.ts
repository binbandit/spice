import type { Measures } from "@/devtools/measures";
import { Membership } from "@/store/family/membership";
import { FamilyTable } from "@/store/family/table";
import type {
  FamilySpec,
  MemberOptions,
  StoreFamily,
} from "@/store/family/types";
import { isWritableStore } from "@/store/guards";
import type { ReadableStore, Store } from "@/store/types";

/** The initial value of a store that holds a keyed family of member stores. */
export const storeFamily = <K, M>(spec: FamilySpec<K, M>): StoreFamily<K, M> =>
  new FamilyTable(spec).latest;

/** Returns the member for `key`, creating it (and republishing the parent with `options.commit`) if absent. */
export const memberOf = <K, M>(
  parent: Store<StoreFamily<K, M>>,
  key: K,
  options?: MemberOptions
): M => {
  const family = parent.get();
  if (!(family instanceof Membership)) {
    throw new TypeError(
      `memberOf needs a store whose value storeFamily built; "${parent.name}" holds something else`
    );
  }
  return family.memberOf(parent, key, options);
};

export const familyText = <K>(
  family: StoreFamily<K, unknown>,
  key: K
): string => {
  if (!(family instanceof Membership)) {
    throw new TypeError(
      "familyText reads a family that storeFamily built; this value is something else"
    );
  }
  return family.text(key);
};

export const isStoreFamily = (
  value: unknown
): value is StoreFamily<unknown, unknown> => value instanceof Membership;

/**
 * For bindings that create members during render: creates `key` as a transition when `parent` is writable and
 * holds its family's latest snapshot, and does nothing otherwise (a read-only view, a stale snapshot).
 */
export const ensureMember = <K, M>(
  parent: ReadableStore<StoreFamily<K, M>>,
  key: K
): void => {
  const family = parent.get();
  if (family instanceof Membership && isWritableStore(parent)) {
    family.ensure(parent, key);
  }
};

/** Registry hooks: families are disposed and measured through the stores that hold them. */
export const disposeFamily = (value: unknown): void => {
  if (value instanceof Membership) {
    value.dispose();
  }
};

export const attachFamilyMeasures = (
  value: unknown,
  measures: Measures
): void => {
  if (value instanceof Membership) {
    value.attachMeasures(measures);
  }
};

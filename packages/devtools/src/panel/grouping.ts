// How the stores page folds rows: repeated names (`name#2`) under one name, and family members under their family.
import type { FamilyRow, StoreRow } from "@/protocol";

export interface StoreGroup {
  readonly key: string;
  /** The row this group stands for: a single store or a family's holder; null for repeated instances. */
  readonly head: StoreRow | null;
  readonly kind: "single" | "instances" | "family";
  readonly children: readonly StoreRow[];
}

const instanceSuffix = /#\d+$/u;

export const baseName = (name: string): string =>
  name.replace(instanceSuffix, "");

export interface GroupOptions {
  readonly search: string;
  readonly hideIdle: boolean;
}

const matches = (row: StoreRow, search: string): boolean =>
  search === "" || row.name.toLowerCase().includes(search);

export const groupStores = (
  rows: readonly StoreRow[],
  families: readonly FamilyRow[],
  options: GroupOptions
): readonly StoreGroup[] => {
  const search = options.search.trim().toLowerCase();
  const familyOf = new Map<string, string>();
  for (const family of families) {
    for (const member of family.members) {
      familyOf.set(member.name, family.name);
    }
  }
  const familyNames = new Set(families.map((family) => family.name));
  const byKey = new Map<
    string,
    { head: StoreRow | null; children: StoreRow[] }
  >();
  const slot = (key: string) => {
    let group = byKey.get(key);
    if (group === undefined) {
      group = { children: [], head: null };
      byKey.set(key, group);
    }
    return group;
  };
  for (const row of rows) {
    const family = familyOf.get(row.name);
    if (family !== undefined) {
      slot(family).children.push(row);
    } else if (familyNames.has(row.name)) {
      slot(row.name).head = row;
    } else {
      slot(baseName(row.name)).children.push(row);
    }
  }

  const groups: StoreGroup[] = [];
  for (const [key, { head, children }] of byKey) {
    const isFamily = familyNames.has(key);
    const visible = children.filter(
      (row) =>
        !(options.hideIdle && row.subscribers === 0) &&
        (matches(row, search) ||
          (isFamily && key.toLowerCase().includes(search)))
    );
    if (isFamily) {
      const headShown = head !== null && matches(head, search);
      if (headShown || visible.length > 0) {
        groups.push({ children: visible, head, key, kind: "family" });
      }
    } else if (children.length === 1 && visible.length === 1) {
      groups.push({
        children: [],
        head: visible[0] ?? null,
        key,
        kind: "single",
      });
    } else if (visible.length > 0) {
      groups.push({ children: visible, head: null, key, kind: "instances" });
    }
  }
  return groups.toSorted((a, b) => a.key.localeCompare(b.key));
};

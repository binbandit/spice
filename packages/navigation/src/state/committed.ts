import type { SlotKind } from "@/catalog/surfaces";
import { isLink, locationText } from "@/links/link";
import type { Link } from "@/links/link";

/** What a slot shows: one link (single slot), a stack of links bottom first (stack slot), or nothing. */
export type Committed = Link | null | readonly Link[];

const noLinks: readonly Link[] = Object.freeze([]);

const isStack = (committed: Committed): committed is readonly Link[] =>
  Array.isArray(committed);

/** The links a committed value shows, bottom first. */
export const linksOf = (committed: Committed): readonly Link[] => {
  if (committed === null) {
    return noLinks;
  }
  return isStack(committed) ? committed : [committed];
};

/** The link on top: the single link, or the last one of a stack. */
export const topOf = (committed: Committed): Link | null =>
  linksOf(committed).at(-1) ?? null;

/** How a slot of `kind` holds `link` on its own. */
export const committedFor = (kind: SlotKind, link: Link | null): Committed => {
  if (link === null) {
    return null;
  }
  return kind === "stack" ? Object.freeze([link]) : link;
};

const isLinkArray = (value: unknown): value is readonly Link[] =>
  Array.isArray(value) && value.every(isLink);

/** Reads a committed value from data that came from outside (a loaded history entry); anything else is nothing. */
export const asCommitted = (value: unknown): Committed =>
  isLink(value) || isLinkArray(value) ? value : null;

/** The very same links: what decides whether a slot recommits (and its revision moves). */
export const identical = (a: Committed, b: Committed): boolean => {
  if (a === b) {
    return true;
  }
  return (
    isStack(a) &&
    isStack(b) &&
    a.length === b.length &&
    a.every((link, index) => link === b[index])
  );
};

/** The same location texts: what history and view transitions compare. */
export const sameContent = (a: Committed, b: Committed): boolean => {
  if (a === b) {
    return true;
  }
  const left = linksOf(a);
  const right = linksOf(b);
  return (
    left.length === right.length &&
    left.every((link, index) => {
      const other = right[index];
      if (other === undefined) {
        return false;
      }
      if (link === other) {
        return true;
      }
      const text = locationText(link);
      return text !== null && text === locationText(other);
    })
  );
};

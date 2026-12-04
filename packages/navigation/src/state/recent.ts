import { locationText } from "@/links/link";
import type { Link } from "@/links/link";

export const noRecent: readonly Link[] = Object.freeze([]);

/**
 * The links a slot keeps mounted hidden after it moved from `shown` to `next`: what it stopped showing (top
 * first), then the older recents, without anything it shows now, at most `retain` of them.
 */
export const nextRecent = ({
  next,
  recent,
  retain,
  shown,
}: {
  readonly shown: readonly Link[];
  readonly next: readonly Link[];
  readonly recent: readonly Link[];
  readonly retain: number;
}): readonly Link[] => {
  if (retain === 0) {
    return noRecent;
  }
  const seen = new Set(
    next.flatMap((link) => {
      const text = locationText(link);
      return text === null ? [] : [text];
    })
  );
  const kept: Link[] = [];
  for (const link of [...shown.toReversed(), ...recent]) {
    if (kept.length === retain) {
      break;
    }
    const text = locationText(link);
    if (text !== null && !seen.has(text)) {
      seen.add(text);
      kept.push(link);
    }
  }
  return kept.length === recent.length &&
    kept.every((link, index) => link === recent[index])
    ? recent
    : kept;
};

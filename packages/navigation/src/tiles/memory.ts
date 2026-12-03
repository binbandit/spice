import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import { activeTab, findPane, listTilePanes } from "@/tiles/panes";
import type { PaneNode, TileRow } from "@/tiles/types";

interface Visit {
  readonly pane: string;
  readonly tab: string;
}

export interface ClosedTab {
  readonly tilesetId: string;
  readonly pane: string;
  readonly index: number;
  readonly tab: Link;
  readonly sequence: number;
}

/**
 * What tile closing policies remember: per pane, its tabs by how recently they were active (`close: recent`);
 * per tileset, the focused pane and tab by recency (`close: row-recent`); closed tabs for `reopenClosedTab`.
 */
export class TileMemory {
  readonly #paneRecency = new Map<string, Map<string, readonly string[]>>();
  readonly #visits = new Map<string, readonly Visit[]>();
  #closed: readonly ClosedTab[] = [];
  #sequence = 0;

  /** Records the row's active tabs and focus as the most recent. */
  notice(tilesetId: string, row: TileRow): void {
    const panes = listTilePanes(row.layout.panes);
    const recency =
      this.#paneRecency.get(tilesetId) ?? new Map<string, readonly string[]>();
    const present = new Map(
      panes.map((pane) => [
        pane.id,
        new Set(pane.tabs.map((tab) => locationText(tab))),
      ])
    );
    for (const pane of panes) {
      const tabs = present.get(pane.id);
      const active = activeTab(pane);
      const text = active === null ? null : locationText(active);
      const known = (recency.get(pane.id) ?? []).filter(
        (tab) => tabs?.has(tab) === true
      );
      recency.set(
        pane.id,
        text === null ? known : [text, ...known.filter((tab) => tab !== text)]
      );
    }
    for (const pane of recency.keys()) {
      if (!present.has(pane)) {
        recency.delete(pane);
      }
    }
    this.#paneRecency.set(tilesetId, recency);
    const focused = findPane(row.layout.panes, row.focus);
    const tab = focused === null ? null : activeTab(focused);
    const text = tab === null ? null : locationText(tab);
    const visits = (this.#visits.get(tilesetId) ?? []).filter(
      (visit) =>
        present.get(visit.pane)?.has(visit.tab) === true &&
        !(visit.pane === row.focus && visit.tab === text)
    );
    this.#visits.set(
      tilesetId,
      text === null ? visits : [{ pane: row.focus, tab: text }, ...visits]
    );
  }

  /** The index (into the tabs left after closing `index`) of the most recently active one, if any. */
  recentIn(tilesetId: string, pane: PaneNode, index: number): number | null {
    const left = pane.tabs.toSpliced(index, 1).map((tab) => locationText(tab));
    for (const text of this.#paneRecency.get(tilesetId)?.get(pane.id) ?? []) {
      const found = left.indexOf(text);
      if (found !== -1) {
        return found;
      }
    }
    return null;
  }

  /** The most recently focused pane and tab of the row that `row` still has. */
  rowRecent(
    tilesetId: string,
    row: TileRow
  ): { readonly pane: string; readonly index: number } | null {
    for (const visit of this.#visits.get(tilesetId) ?? []) {
      const pane = findPane(row.layout.panes, visit.pane);
      const index =
        pane?.tabs.findIndex((tab) => locationText(tab) === visit.tab) ?? -1;
      if (pane !== null && index !== -1) {
        return { index, pane: pane.id };
      }
    }
    return null;
  }

  /** Remembers closed tabs, keeping at most `max` per tileset (the oldest go first). */
  remember(
    tilesetId: string,
    tabs: readonly Omit<ClosedTab, "sequence" | "tilesetId">[],
    max: number
  ): void {
    let closed = this.#closed;
    for (const tab of tabs) {
      this.#sequence += 1;
      const text = locationText(tab.tab);
      closed = [
        ...closed.filter(
          (entry) =>
            entry.tilesetId !== tilesetId || locationText(entry.tab) !== text
        ),
        { ...tab, sequence: this.#sequence, tilesetId },
      ];
    }
    const mine = closed.filter((entry) => entry.tilesetId === tilesetId);
    const over = new Set(mine.slice(0, Math.max(0, mine.length - max)));
    this.#closed =
      over.size === 0 ? closed : closed.filter((entry) => !over.has(entry));
  }

  /** Takes the most recently closed tab among `tilesets` (any when not given). */
  takeClosed(tilesets: readonly string[] | undefined): ClosedTab | null {
    const candidates = this.#closed.filter(
      (entry) => tilesets === undefined || tilesets.includes(entry.tilesetId)
    );
    const latest = candidates.at(-1);
    if (latest === undefined) {
      return null;
    }
    this.#closed = this.#closed.filter((entry) => entry !== latest);
    return latest;
  }

  forget(tilesetId: string): void {
    this.#paneRecency.delete(tilesetId);
    this.#visits.delete(tilesetId);
    this.#closed = this.#closed.filter(
      (entry) => entry.tilesetId !== tilesetId
    );
  }
}

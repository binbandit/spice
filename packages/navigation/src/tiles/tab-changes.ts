import { locationText, sameLink } from "@/links/link";
import type { Link } from "@/links/link";
import { departureOf } from "@/runtime/departure";
import type { Confirmations } from "@/runtime/guards";
import type { TilesCore } from "@/tiles/core";
import { listTilePanes, replaceTabs, withoutEmptyPanes } from "@/tiles/panes";
import { departingTabs, withPanes } from "@/tiles/rows";
import type { TileRow } from "@/tiles/types";

export const rowsWith = (
  core: TilesCore,
  source: Link,
  ids = core.index.get()
): TileRow[] =>
  ids.flatMap((id) => {
    const row = core.rowOf(id);
    return row !== null &&
      listTilePanes(row.layout.panes).some((pane) =>
        pane.tabs.some((tab) => sameLink(tab, source))
      )
      ? [row]
      : [];
  });

/** Confirm all affected rows together. Never replay an old plan against a row edited during a prompt or load. */
export const planTabChange = (
  core: TilesCore,
  rows: readonly TileRow[],
  source: Link,
  target: Link | null,
  replacement?: Link
) => {
  const changes = rows.map((row) => {
    const replaced = replaceTabs(row.layout.panes, (tab) =>
      sameLink(tab, source) ? target : tab
    );
    const panes = target === null ? withoutEmptyPanes(replaced) : replaced;
    return {
      id: row.layout.id,
      row,
      next: panes === null ? null : withPanes(row, panes),
    };
  });
  const tabs = changes.flatMap(({ row, next }) => departingTabs(row, next));
  const departure = () =>
    replacement === undefined
      ? { before: {}, after: {}, tabs }
      : departureOf(
          core.store,
          { kind: "open", link: replacement, history: "replace" },
          tabs
        );
  const current = () => changes.every(({ id, row }) => core.rowOf(id) === row);
  const ids = changes.map(({ id }) => id);
  const asked: Confirmations = new Set();
  const { guards, attempts } = core.context;
  const begin = (slots: readonly string[] = []) =>
    attempts.begin([...slots, ...ids.map((id) => `tileset:${id}`)]);
  const confirm = (signal: AbortSignal) =>
    guards.allow(departure, signal, asked);
  const commit = (): boolean => {
    if (!current() || changes.length === 0) {
      return false;
    }
    for (const { id, row, next } of changes) {
      if (!core.commitChange(id, row, next)) {
        return false;
      }
    }
    const from = locationText(source);
    const to = locationText(target);
    if (from !== null && to !== null) {
      core.store.dispatch({ from, kind: "retarget-tiles", tilesets: ids, to });
    }
    return true;
  };
  return {
    asked,
    begin,
    commit,
    confirm,
    current,
    needsConfirmation: guards.wouldAsk(departure()),
  };
};

export const changeTabs = async (
  core: TilesCore,
  source: Link,
  target: Link | null,
  ids?: readonly string[]
): Promise<boolean> => {
  const plan = planTabChange(core, rowsWith(core, source, ids), source, target);
  if (!plan.needsConfirmation) {
    return plan.commit();
  }
  const attempt = plan.begin();
  try {
    return (
      (await plan.confirm(attempt.signal)) && attempt.current && plan.commit()
    );
  } finally {
    attempt.end();
  }
};

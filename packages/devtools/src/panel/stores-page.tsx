import { useEffect, useRef, useState } from "react";

import type { PublishStats } from "@/panel/client";
import { usePanelState } from "@/panel/context";
import { groupStores } from "@/panel/grouping";
import type { StoreGroup } from "@/panel/grouping";
import { ChevronIcon } from "@/panel/icons";
import type { StoreRow } from "@/protocol";

const flashMs = 900;

export const FamilyBadge = ({ family }: { readonly family: string }) => (
  <span className="dd-badge" data-tone={family}>
    {family}
  </span>
);

export const StatusCell = ({ status }: { readonly status: string | null }) =>
  status === null ? (
    <span className="dd-faint">-</span>
  ) : (
    <span className="dd-status-cell" data-status={status}>
      {status}
    </span>
  );

const formatMs = (ms: number): string =>
  ms < 1 ? `${(ms * 1000).toFixed(0)}µs` : `${ms.toFixed(2)}ms`;

interface RowProps {
  readonly row: StoreRow;
  readonly depth: number;
  readonly measuring: boolean;
  readonly selected: boolean;
  readonly onOpen: (name: string) => void;
}

const StoreRowView = ({
  row,
  depth,
  measuring,
  selected,
  onOpen,
}: RowProps) => {
  const ref = useRef<HTMLTableRowElement>(null);
  const committedAt = usePanelState((state) => state.committedAt.get(row.name));
  const publish = usePanelState((state) => state.publish.get(row.name));
  // A commit flashes the row once; the animation lives on the element, so re-renders do not restart it.
  useEffect(() => {
    const element = ref.current;
    if (committedAt !== undefined && element !== null) {
      // Keyframes need a resolved color: custom properties do not animate reliably here.
      const flash = getComputedStyle(element)
        .getPropertyValue("--dd-flash")
        .trim();
      element.animate(
        [{ backgroundColor: flash }, { backgroundColor: "transparent" }],
        {
          duration: flashMs,
          easing: "ease-out",
        }
      );
    }
  }, [committedAt]);
  return (
    <tr data-selected={selected} ref={ref}>
      <td>
        <span className="dd-cell-name">
          {depth > 0 ? <span className="dd-indent" /> : null}
          <span className="dd-indent" />
          <button
            className="dd-name-button"
            onClick={() => onOpen(row.name)}
            type="button"
          >
            <span className="dd-name">{row.name}</span>
          </button>
        </span>
      </td>
      <td>
        <FamilyBadge family={row.family} />
      </td>
      <td className="dd-num">
        {row.version ?? <span className="dd-faint">-</span>}
      </td>
      <td>
        {row.lastCommit === null ? (
          <span className="dd-faint">-</span>
        ) : (
          <span className="dd-commit" data-kind={row.lastCommit}>
            {row.lastCommit}
          </span>
        )}
      </td>
      <td>
        <StatusCell status={row.status} />
      </td>
      <td className="dd-num">{row.subscribers}</td>
      <td className="dd-num">
        {row.recomputes ?? <span className="dd-faint">-</span>}
      </td>
      {measuring ? <PublishCell stats={publish} /> : null}
      <td className="dd-muted">
        <span className="dd-name">{row.dependencies?.join(", ") ?? ""}</span>
      </td>
    </tr>
  );
};

const PublishCell = ({
  stats,
}: {
  readonly stats: PublishStats | undefined;
}) => (
  <td
    className="dd-num"
    title={stats === undefined ? undefined : `${stats.count} publishes`}
  >
    {stats === undefined ? (
      <span className="dd-faint">-</span>
    ) : (
      <>
        {formatMs(stats.totalMs / stats.count)}
        <span className="dd-faint"> / {formatMs(stats.maxMs)}</span>
      </>
    )}
  </td>
);

const sum = (rows: readonly StoreRow[], pick: (row: StoreRow) => number) =>
  rows.reduce((total, row) => total + pick(row), 0);

interface GroupProps {
  readonly group: StoreGroup;
  readonly measuring: boolean;
  readonly selected: string | null;
  readonly expanded: boolean;
  readonly onToggle: (key: string) => void;
  readonly onOpen: (name: string) => void;
}

const GroupHead = ({
  group,
  measuring,
  expanded,
  onToggle,
  onOpen,
  selected,
}: GroupProps) => {
  const { head, children } = group;
  const label =
    group.kind === "family"
      ? `${children.length} member${children.length === 1 ? "" : "s"}`
      : `${children.length} instances`;
  return (
    <tr data-selected={head !== null && selected === head.name}>
      <td>
        <span className="dd-cell-name">
          <button
            aria-expanded={expanded}
            aria-label={`${expanded ? "Collapse" : "Expand"} ${group.key}`}
            className="dd-chevron"
            onClick={() => onToggle(group.key)}
            type="button"
          >
            <ChevronIcon />
          </button>
          {head === null ? (
            <span className="dd-name">{group.key}</span>
          ) : (
            <button
              className="dd-name-button"
              onClick={() => onOpen(head.name)}
              type="button"
            >
              <span className="dd-name">{head.name}</span>
            </button>
          )}
          <span className="dd-count">{label}</span>
        </span>
      </td>
      <td>
        {group.kind === "family" ? (
          <FamilyBadge family="family" />
        ) : (
          <FamilyBadge family={children[0]?.family ?? "named"} />
        )}
      </td>
      <td className="dd-num">
        {head?.version ?? <span className="dd-faint">-</span>}
      </td>
      <td>
        <span className="dd-faint">-</span>
      </td>
      <td>
        <span className="dd-faint">-</span>
      </td>
      <td className="dd-num">{sum(children, (row) => row.subscribers)}</td>
      <td className="dd-num">
        {children.some((row) => row.recomputes !== undefined) ? (
          sum(children, (row) => row.recomputes ?? 0)
        ) : (
          <span className="dd-faint">-</span>
        )}
      </td>
      {measuring ? (
        <td className="dd-num">
          <span className="dd-faint">-</span>
        </td>
      ) : null}
      <td className="dd-muted">{head?.dependencies?.join(", ")}</td>
    </tr>
  );
};

const GroupRows = (props: GroupProps) => {
  const { group, measuring, onOpen, selected, expanded } = props;
  if (group.kind === "single" && group.head !== null) {
    return (
      <StoreRowView
        depth={0}
        measuring={measuring}
        onOpen={onOpen}
        row={group.head}
        selected={selected === group.head.name}
      />
    );
  }
  return (
    <>
      <GroupHead {...props} />
      {expanded
        ? group.children.map((row) => (
            <StoreRowView
              depth={1}
              key={row.name}
              measuring={measuring}
              onOpen={onOpen}
              row={row}
              selected={selected === row.name}
            />
          ))
        : null}
    </>
  );
};

export const StoresPage = ({
  search,
  selected,
  onOpen,
}: {
  readonly search: string;
  readonly selected: string | null;
  readonly onOpen: (name: string) => void;
}) => {
  const stores = usePanelState((state) => state.snapshot.stores);
  const families = usePanelState((state) => state.snapshot.families);
  const measuring = usePanelState((state) => state.measuring);
  const [hideIdle, setHideIdle] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const groups = groupStores(stores, families, { hideIdle, search });
  const toggle = (key: string) => {
    const next = new Set(collapsed);
    if (!next.delete(key)) {
      next.add(key);
    }
    setCollapsed(next);
  };
  const shown = groups.reduce(
    (total, group) =>
      total + group.children.length + (group.head === null ? 0 : 1),
    0
  );

  return (
    <div className="dd-page">
      <div className="dd-toolbar">
        <label className="dd-check">
          <input
            checked={hideIdle}
            onChange={(event) => setHideIdle(event.currentTarget.checked)}
            type="checkbox"
          />
          Hide idle
        </label>
        <span className="dd-spacer" />
        <span>
          {shown === stores.length
            ? `${stores.length} stores`
            : `${shown} of ${stores.length} stores`}
        </span>
      </div>
      {groups.length === 0 ? (
        <div className="dd-empty">
          <div>
            <strong>
              {stores.length === 0 ? "No stores yet" : "No matching stores"}
            </strong>
            {stores.length === 0
              ? "Named stores, resources and derived stores appear here once the app creates them."
              : "Try a different search, or show idle stores."}
          </div>
        </div>
      ) : (
        <div className="dd-scroll">
          <table className="dd-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Kind</th>
                <th className="dd-num">Version</th>
                <th>Last commit</th>
                <th>Status</th>
                <th className="dd-num">Subscribers</th>
                <th className="dd-num">Recomputes</th>
                {measuring ? (
                  <th className="dd-num">Publish avg / max</th>
                ) : null}
                <th>Depends on</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => (
                <GroupRows
                  expanded={!collapsed.has(group.key)}
                  group={group}
                  key={group.key}
                  measuring={measuring}
                  onOpen={onOpen}
                  onToggle={toggle}
                  selected={selected}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

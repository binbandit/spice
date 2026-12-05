import { useState } from "react";

import { usePanelClient, usePanelState } from "@/panel/context";
import { count, countShown } from "@/panel/count";
import { formatMs } from "@/panel/format";
import { countOverruns, emptyRenders } from "@/panel/renders";
import type { AppRenders, BoundaryRenders, Timing } from "@/panel/renders";

const matches = (entry: BoundaryRenders, search: string) =>
  search === "" ||
  entry.boundary.toLowerCase().includes(search) ||
  entry.budgetId.toLowerCase().includes(search);

const Faint = () => <span className="sd-faint">-</span>;

const formatSeconds = (ms: number): string => `${(ms / 1000).toFixed(2)}s`;

/** A duration that turns red when it went over budget at least once. */
const MsCell = ({
  ms,
  over,
  title,
}: {
  readonly ms: number | null;
  readonly over: boolean;
  readonly title?: string | undefined;
}) => (
  <td className="sd-num" data-over={over} title={title}>
    {ms === null ? <Faint /> : formatMs(ms)}
  </td>
);

/** Count, average and max of renders or fallbacks; the max turns red once any went over budget. */
const TimingCells = ({
  noun,
  timing,
}: {
  readonly noun: string;
  readonly timing: Timing | null;
}) => {
  if (timing === null) {
    return (
      <>
        <td className="sd-num sd-group-start">
          <Faint />
        </td>
        <MsCell ms={null} over={false} />
        <MsCell ms={null} over={false} />
      </>
    );
  }
  return (
    <>
      <td className="sd-num sd-group-start">
        <span className="sd-cell-num">
          {timing.over === 0 ? null : (
            <span
              className="sd-badge"
              data-tone="over"
              title={`${count(timing.over, noun)} over budget`}
            >
              {timing.over} over
            </span>
          )}
          {timing.count}
        </span>
      </td>
      <MsCell
        ms={timing.totalMs / timing.count}
        over={false}
        title={`last ${formatMs(timing.lastMs)}`}
      />
      <MsCell ms={timing.maxMs} over={timing.over > 0} />
    </>
  );
};

const BoundaryRow = ({
  entry,
  budgetMs,
  showing,
}: {
  readonly entry: BoundaryRenders;
  readonly budgetMs: number | null;
  readonly showing: boolean;
}) => (
  <tr
    data-gone={!entry.shown}
    title={entry.shown ? undefined : "Not on screen: unmounted or hidden"}
  >
    <td>
      <span className="sd-cell-name">
        <span className="sd-name">{entry.boundary}</span>
        {showing ? (
          <span className="sd-badge" data-tone="loading">
            loading
          </span>
        ) : null}
      </span>
    </td>
    <td className="sd-muted">{entry.slot}</td>
    <td className="sd-num sd-muted" title={entry.budgetId}>
      {budgetMs === null ? <Faint /> : formatMs(budgetMs)}
    </td>
    <TimingCells noun="render" timing={entry.renders} />
    <TimingCells noun="fallback" timing={entry.fallbacks} />
  </tr>
);

const Overruns = ({ renders }: { readonly renders: AppRenders }) =>
  renders.overruns.length === 0 ? null : (
    <>
      <div className="sd-section-title">Latest over budget</div>
      <table className="sd-table">
        <thead>
          <tr>
            <th className="sd-num">At</th>
            <th className="sd-fit">View</th>
            <th className="sd-fit">What</th>
            <th className="sd-num">Took</th>
            <th className="sd-num">Budget</th>
            <th>Location</th>
          </tr>
        </thead>
        <tbody>
          {renders.overruns.map((overrun) => (
            <tr key={overrun.seq}>
              <td className="sd-num sd-muted" title="On the app's clock">
                {formatSeconds(overrun.atMs)}
              </td>
              <td>
                <span className="sd-name">{overrun.boundary}</span>
              </td>
              <td className="sd-muted">{overrun.phase}</td>
              <td className="sd-num" data-over>
                {formatMs(overrun.ms)}
              </td>
              <td className="sd-num sd-muted">
                {overrun.budgetMs === null ? (
                  <Faint />
                ) : (
                  formatMs(overrun.budgetMs)
                )}
              </td>
              <td className="sd-muted">
                {overrun.link === null ? (
                  <Faint />
                ) : (
                  <span className="sd-name">{overrun.link}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );

const AppRendersView = ({
  app,
  search,
}: {
  readonly app: string;
  readonly search: string;
}) => {
  const client = usePanelClient();
  const watching = usePanelState((state) => state.watching);
  const renders = usePanelState(
    (state) => state.renders.get(app) ?? emptyRenders
  );
  // Until a timed event reports a view's budget, the app's own budget map says it.
  const budgets = usePanelState(
    (state) =>
      state.snapshot.apps.find((candidate) => candidate.name === app)?.budgets
  );
  const budgetOf = (entry: BoundaryRenders) =>
    entry.budgetMs ?? budgets?.[entry.budgetId] ?? null;
  const entries = [...renders.boundaries.values()].toSorted((left, right) =>
    left.boundary.localeCompare(right.boundary)
  );
  const query = search.trim().toLowerCase();
  const shown = entries.filter((entry) => matches(entry, query));
  const showing = new Set(
    Array.from(
      renders.showing.values(),
      (shownFallback) => shownFallback.boundary
    )
  );
  const over = countOverruns(renders);
  let body = (
    <div className="sd-empty">
      <div>
        <strong>No matching views</strong>
        Search matches view names and budget ids.
      </div>
    </div>
  );
  if (entries.length === 0) {
    body = (
      <div className="sd-empty">
        <div>
          <strong>No renders yet</strong>
          {watching
            ? "Use the app: each view commit and loading fallback shows up here."
            : "Resume to time renders: nothing is recorded while paused."}
        </div>
      </div>
    );
  } else if (shown.length > 0) {
    body = (
      <div className="sd-scroll">
        <table className="sd-table">
          <thead className="sd-grouped">
            <tr>
              <th className="sd-fit" rowSpan={2}>
                View
              </th>
              <th className="sd-fit" rowSpan={2}>
                Slot
              </th>
              <th className="sd-num" rowSpan={2}>
                Budget
              </th>
              <th className="sd-group sd-group-start" colSpan={3}>
                Renders
              </th>
              <th className="sd-group sd-group-start" colSpan={3}>
                Loading fallbacks
              </th>
            </tr>
            <tr>
              <th className="sd-num sd-group-start">Count</th>
              <th className="sd-num">Avg</th>
              <th className="sd-num">Max</th>
              <th className="sd-num sd-group-start">Count</th>
              <th className="sd-num">Avg</th>
              <th className="sd-num">Max</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((entry) => (
              <BoundaryRow
                budgetMs={budgetOf(entry)}
                entry={entry}
                key={entry.boundary}
                showing={showing.has(entry.boundary)}
              />
            ))}
          </tbody>
        </table>
        <Overruns renders={renders} />
      </div>
    );
  }
  return (
    <div className="sd-detail">
      <div className="sd-toolbar">
        <span>{countShown(shown.length, entries.length, "view")}</span>
        {over === 0 ? null : (
          <span className="sd-over-count">{over} over budget</span>
        )}
        {renders.firstPresentedMs === null ? null : (
          <span title="From creating the app to its first workspace view's commit">
            First view in {formatMs(renders.firstPresentedMs)}
          </span>
        )}
        <span className="sd-spacer" />
        <button
          className="sd-button"
          disabled={entries.length === 0}
          onClick={() => client.clearRenders()}
          type="button"
        >
          Clear
        </button>
      </div>
      {body}
    </div>
  );
};

export const RendersPage = ({ search }: { readonly search: string }) => {
  const apps = usePanelState((state) => state.snapshot.apps)
    .filter((candidate) => candidate.tracesRenders)
    .map((candidate) => candidate.name);
  const [selected, setSelected] = useState<string | null>(null);
  const app = apps.find((name) => name === selected) ?? apps[0];
  if (app === undefined) {
    return <div className="sd-empty">No app reports render timings.</div>;
  }
  if (apps.length === 1) {
    return (
      <div className="sd-page">
        <AppRendersView app={app} search={search} />
      </div>
    );
  }
  return (
    <div className="sd-split">
      <nav aria-label="Apps" className="sd-list">
        {apps.map((name) => (
          <button
            aria-current={name === app}
            className="sd-list-item"
            key={name}
            onClick={() => setSelected(name)}
            type="button"
          >
            <span className="sd-name">{name}</span>
          </button>
        ))}
      </nav>
      <AppRendersView app={app} search={search} />
    </div>
  );
};

import { useState } from "react";

import { usePanelClient, usePanelState } from "@/panel/context";
import { count, countShown } from "@/panel/count";
import { formatMs } from "@/panel/format";
import { countOverruns, emptyRenders } from "@/panel/renders";
import type { AppRenders, EntrypointRenders, Timing } from "@/panel/renders";

const matches = (entry: EntrypointRenders, search: string) =>
  search === "" ||
  entry.entrypoint.toLowerCase().includes(search) ||
  entry.budgetId.toLowerCase().includes(search);

const Faint = () => <span className="dd-faint">-</span>;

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
  <td className="dd-num" data-over={over} title={title}>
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
        <td className="dd-num dd-group-start">
          <Faint />
        </td>
        <MsCell ms={null} over={false} />
        <MsCell ms={null} over={false} />
      </>
    );
  }
  return (
    <>
      <td className="dd-num dd-group-start">
        <span className="dd-cell-num">
          {timing.over === 0 ? null : (
            <span
              className="dd-badge"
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

const EntrypointRow = ({
  entry,
  showing,
}: {
  readonly entry: EntrypointRenders;
  readonly showing: boolean;
}) => (
  <tr>
    <td>
      <span className="dd-cell-name">
        <span className="dd-name">{entry.entrypoint}</span>
        {showing ? (
          <span className="dd-badge" data-tone="loading">
            loading
          </span>
        ) : null}
      </span>
    </td>
    <td className="dd-muted">{entry.slot}</td>
    <td className="dd-num dd-muted" title={entry.budgetId}>
      {entry.budgetMs === null ? <Faint /> : formatMs(entry.budgetMs)}
    </td>
    <TimingCells noun="render" timing={entry.renders} />
    <TimingCells noun="fallback" timing={entry.fallbacks} />
  </tr>
);

const Overruns = ({ renders }: { readonly renders: AppRenders }) =>
  renders.overruns.length === 0 ? null : (
    <>
      <div className="dd-section-title">Latest over budget</div>
      <table className="dd-table">
        <thead>
          <tr>
            <th className="dd-num">At</th>
            <th className="dd-fit">Entrypoint</th>
            <th className="dd-fit">What</th>
            <th className="dd-num">Took</th>
            <th className="dd-num">Budget</th>
            <th>Location</th>
          </tr>
        </thead>
        <tbody>
          {renders.overruns.map((overrun) => (
            <tr key={overrun.seq}>
              <td className="dd-num dd-muted" title="On the app's clock">
                {formatSeconds(overrun.atMs)}
              </td>
              <td>
                <span className="dd-name">{overrun.entrypoint}</span>
              </td>
              <td className="dd-muted">{overrun.phase}</td>
              <td className="dd-num" data-over>
                {formatMs(overrun.ms)}
              </td>
              <td className="dd-num dd-muted">
                {overrun.budgetMs === null ? (
                  <Faint />
                ) : (
                  formatMs(overrun.budgetMs)
                )}
              </td>
              <td className="dd-muted">
                {overrun.link === null ? (
                  <Faint />
                ) : (
                  <span className="dd-name">{overrun.link}</span>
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
  const entries = [...renders.entrypoints.values()].toSorted((left, right) =>
    left.entrypoint.localeCompare(right.entrypoint)
  );
  const query = search.trim().toLowerCase();
  const shown = entries.filter((entry) => matches(entry, query));
  const showing = new Set(
    Array.from(
      renders.showing.values(),
      (shownFallback) => shownFallback.entrypoint
    )
  );
  const over = countOverruns(renders);
  let body = (
    <div className="dd-empty">
      <div>
        <strong>No matching entrypoints</strong>
        Search matches entrypoint ids and budget ids.
      </div>
    </div>
  );
  if (entries.length === 0) {
    body = (
      <div className="dd-empty">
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
      <div className="dd-scroll">
        <table className="dd-table">
          <thead className="dd-grouped">
            <tr>
              <th className="dd-fit" rowSpan={2}>
                Entrypoint
              </th>
              <th className="dd-fit" rowSpan={2}>
                Slot
              </th>
              <th className="dd-num" rowSpan={2}>
                Budget
              </th>
              <th className="dd-group dd-group-start" colSpan={3}>
                Renders
              </th>
              <th className="dd-group dd-group-start" colSpan={3}>
                Loading fallbacks
              </th>
            </tr>
            <tr>
              <th className="dd-num dd-group-start">Count</th>
              <th className="dd-num">Avg</th>
              <th className="dd-num">Max</th>
              <th className="dd-num dd-group-start">Count</th>
              <th className="dd-num">Avg</th>
              <th className="dd-num">Max</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((entry) => (
              <EntrypointRow
                entry={entry}
                key={entry.entrypoint}
                showing={showing.has(entry.entrypoint)}
              />
            ))}
          </tbody>
        </table>
        <Overruns renders={renders} />
      </div>
    );
  }
  return (
    <div className="dd-detail">
      <div className="dd-toolbar">
        <span>{countShown(shown.length, entries.length, "entrypoint")}</span>
        {over === 0 ? null : (
          <span className="dd-over-count">{over} over budget</span>
        )}
        <span className="dd-spacer" />
        <button
          className="dd-button"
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
    return <div className="dd-empty">No app reports render timings.</div>;
  }
  if (apps.length === 1) {
    return (
      <div className="dd-page">
        <AppRendersView app={app} search={search} />
      </div>
    );
  }
  return (
    <div className="dd-split">
      <nav aria-label="Apps" className="dd-list">
        {apps.map((name) => (
          <button
            aria-current={name === app}
            className="dd-list-item"
            key={name}
            onClick={() => setSelected(name)}
            type="button"
          >
            <span className="dd-name">{name}</span>
          </button>
        ))}
      </nav>
      <AppRendersView app={app} search={search} />
    </div>
  );
};

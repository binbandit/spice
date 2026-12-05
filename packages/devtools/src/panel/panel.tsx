import { useState } from "react";

import { productName } from "@/brand";
import { AppPage } from "@/panel/app-page";
import type { PanelClient, PanelState } from "@/panel/client";
import {
  PanelClientContext,
  usePanelClient,
  usePanelState,
} from "@/panel/context";
import { countEdges, EdgesPage } from "@/panel/edges-page";
import { GraphPage } from "@/panel/graph-page";
import {
  CloseIcon,
  GaugeIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
} from "@/panel/icons";
import { countOverruns } from "@/panel/renders";
import { RendersPage } from "@/panel/renders-page";
import { StoresPage } from "@/panel/stores-page";
import { ValuesPage } from "@/panel/values-page";

export type PanelPage =
  | "stores"
  | "graph"
  | "values"
  | "edges"
  | "renders"
  | "app";

/** What each page's filter searches. The store pages share one, so a filter follows you between them. */
const filterOf = {
  app: null,
  edges: "edges",
  graph: "stores",
  renders: "entrypoints",
  stores: "stores",
  values: "stores",
} as const satisfies Record<
  PanelPage,
  "stores" | "edges" | "entrypoints" | null
>;

/** Over-budget renders and fallbacks across every app, for the Renders tab. */
const totalOverruns = (state: PanelState): number => {
  let over = 0;
  for (const renders of state.renders.values()) {
    over += countOverruns(renders);
  }
  return over;
};

const Status = () => {
  const connection = usePanelState((state) => state.connection);
  const watching = usePanelState((state) => state.watching);
  if (connection === null) {
    return (
      <span className="dd-status">
        <span className="dd-dot" />
        <span className="dd-status-text">Waiting for the app…</span>
      </span>
    );
  }
  return (
    <span className="dd-status" title={connection.label}>
      <span className="dd-dot" data-state={watching ? "live" : "paused"} />
      <span className="dd-status-text">
        {watching ? connection.label : "Paused"}
      </span>
    </span>
  );
};

const Controls = ({
  onClose,
}: {
  readonly onClose: (() => void) | undefined;
}) => {
  const client = usePanelClient();
  const watching = usePanelState((state) => state.watching);
  const measuring = usePanelState((state) => state.measuring);
  return (
    <>
      <button
        aria-pressed={measuring}
        className="dd-button"
        onClick={() => client.setMeasuring(!measuring)}
        title="Measure publish timings"
        type="button"
      >
        <GaugeIcon />
        Measure
      </button>
      <button
        aria-label={watching ? "Pause" : "Resume"}
        className="dd-button"
        onClick={() => client.setWatching(!watching)}
        title={watching ? "Pause: stop listening to the app" : "Resume"}
        type="button"
      >
        {watching ? <PauseIcon /> : <PlayIcon />}
      </button>
      <button
        aria-label="Refresh"
        className="dd-button"
        disabled={!watching}
        onClick={() => client.refresh()}
        title="Refresh"
        type="button"
      >
        <RefreshIcon />
      </button>
      {onClose === undefined ? null : (
        <>
          <span className="dd-divider" />
          <button
            aria-label="Close devtools"
            className="dd-button"
            onClick={onClose}
            title="Close"
            type="button"
          >
            <CloseIcon />
          </button>
        </>
      )}
    </>
  );
};

const Shell = ({ onClose }: { readonly onClose: (() => void) | undefined }) => {
  const storeCount = usePanelState((state) => state.snapshot.stores.length);
  const hasApps = usePanelState((state) => state.snapshot.apps.length > 0);
  const edgeCount = usePanelState((state) => countEdges(state.snapshot.edges));
  const tracesRenders = usePanelState((state) =>
    state.snapshot.apps.some((app) => app.tracesRenders)
  );
  const overruns = usePanelState(totalOverruns);
  const warnings = usePanelState((state) => state.snapshot.warnings);
  const [page, setPage] = useState<PanelPage>("stores");
  const [searches, setSearches] = useState({
    edges: "",
    entrypoints: "",
    stores: "",
  });
  const search = searches.stores;
  const [selected, setSelected] = useState<string | null>(null);
  const open = (name: string) => {
    setSelected(name);
    setPage("values");
  };
  const tabs: readonly { readonly id: PanelPage; readonly label: string }[] = [
    { id: "stores", label: "Stores" },
    { id: "graph", label: "Graph" },
    { id: "values", label: "Values" },
    ...(edgeCount > 0 ? [{ id: "edges", label: "Edges" } as const] : []),
    ...(tracesRenders ? [{ id: "renders", label: "Renders" } as const] : []),
    ...(hasApps ? [{ id: "app", label: "App" } as const] : []),
  ];
  // A page whose targets all went away falls back to Stores.
  const shownPage = tabs.some((tab) => tab.id === page) ? page : "stores";
  const filter = filterOf[shownPage];
  let body = <StoresPage onOpen={open} search={search} selected={selected} />;
  if (shownPage === "graph") {
    body = <GraphPage onOpen={open} search={search} />;
  } else if (shownPage === "values") {
    body = (
      <ValuesPage onSelect={setSelected} search={search} selected={selected} />
    );
  } else if (shownPage === "edges") {
    body = <EdgesPage search={searches.edges} />;
  } else if (shownPage === "renders") {
    body = <RendersPage search={searches.entrypoints} />;
  } else if (shownPage === "app") {
    body = <AppPage />;
  }

  return (
    <div className="dd-root">
      <div className="dd-bar">
        <span className="dd-brand">
          <span className="dd-mark" />
          {productName}
        </span>
        <div aria-label="Pages" className="dd-tabs" role="tablist">
          {tabs.map((tab) => (
            <button
              aria-selected={shownPage === tab.id}
              className="dd-tab"
              key={tab.id}
              onClick={() => setPage(tab.id)}
              role="tab"
              type="button"
            >
              {tab.label}
              {tab.id === "stores" ? (
                <span className="dd-count">{storeCount}</span>
              ) : null}
              {tab.id === "edges" ? (
                <span className="dd-count">{edgeCount}</span>
              ) : null}
              {tab.id === "renders" && overruns > 0 ? (
                <span
                  className="dd-count dd-over-count"
                  title={`${overruns} over budget`}
                >
                  {overruns}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <span className="dd-spacer" />
        {filter === null ? null : (
          <input
            aria-label={`Filter ${filter}`}
            className="dd-search"
            onChange={(event) => {
              const { value } = event.currentTarget;
              setSearches((previous) => ({ ...previous, [filter]: value }));
            }}
            placeholder={`Filter ${filter}`}
            type="search"
            value={searches[filter]}
          />
        )}
        <Status />
        <Controls onClose={onClose} />
      </div>
      {warnings.map((warning) => (
        <div className="dd-warning" key={warning}>
          {warning}
        </div>
      ))}
      {body}
    </div>
  );
};

export interface DevtoolsPanelProps {
  readonly client: PanelClient;
  /** Shows a close button (the overlay). */
  readonly onClose?: () => void;
}

export const DevtoolsPanel = ({ client, onClose }: DevtoolsPanelProps) => (
  <PanelClientContext value={client}>
    <Shell onClose={onClose} />
  </PanelClientContext>
);

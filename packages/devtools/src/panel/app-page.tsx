import { useState } from "react";
import type { FormEvent } from "react";

import { usePanelClient, usePanelState } from "@/panel/context";
import { count } from "@/panel/count";
import { ValueTree } from "@/panel/value-tree";
import type { AppRow } from "@/protocol";

const NavigateForm = ({ app }: { readonly app: string }) => {
  const client = usePanelClient();
  const [location, setLocation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    let failure: string | null = null;
    try {
      await client.navigate(app, location);
    } catch (error_) {
      failure = error_ instanceof Error ? error_.message : String(error_);
    }
    setBusy(false);
    setError(failure);
  };
  return (
    <>
      <form className="dd-form" onSubmit={submit}>
        <input
          aria-label="Location to open"
          className="dd-search"
          onChange={(event) => setLocation(event.currentTarget.value)}
          placeholder="Open a location, e.g. /settings/profile"
          value={location}
        />
        <button
          className="dd-button dd-button-bordered"
          disabled={busy || location === ""}
          type="submit"
        >
          Open
        </button>
      </form>
      {error === null ? null : <div className="dd-error">{error}</div>}
    </>
  );
};

const AppView = ({ app }: { readonly app: AppRow }) => (
  <div className="dd-detail">
    <div className="dd-detail-head">
      <span className="dd-detail-title">{app.name}</span>
      <span className="dd-muted">
        {count(app.entrypoints.length, "entrypoint")}
      </span>
    </div>
    {app.canNavigate ? <NavigateForm app={app.name} /> : null}
    <div className="dd-scroll">
      <div className="dd-section-title">Current location</div>
      <div className="dd-detail-body">
        <ValueTree value={app.location} />
      </div>
      {app.entrypoints.length > 0 ? (
        <>
          <div className="dd-section-title">Entrypoints</div>
          <table className="dd-table">
            <thead>
              <tr>
                <th className="dd-fit">Id</th>
                <th>Surface</th>
              </tr>
            </thead>
            <tbody>
              {app.entrypoints.map((entrypoint) => (
                <tr key={entrypoint.id}>
                  <td>
                    <span className="dd-name">{entrypoint.id}</span>
                  </td>
                  <td className="dd-muted">{entrypoint.surface ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </div>
  </div>
);

export const AppPage = () => {
  const apps = usePanelState((state) => state.snapshot.apps);
  const [selected, setSelected] = useState<string | null>(null);
  const app = apps.find((candidate) => candidate.name === selected) ?? apps[0];
  if (app === undefined) {
    return <div className="dd-empty">No navigation app registered.</div>;
  }
  if (apps.length === 1) {
    return (
      <div className="dd-page">
        <AppView app={app} />
      </div>
    );
  }
  return (
    <div className="dd-split">
      <nav aria-label="Apps" className="dd-list">
        {apps.map((candidate) => (
          <button
            aria-current={candidate.name === app.name}
            className="dd-list-item"
            key={candidate.name}
            onClick={() => setSelected(candidate.name)}
            type="button"
          >
            <span className="dd-name">{candidate.name}</span>
          </button>
        ))}
      </nav>
      <AppView app={app} />
    </div>
  );
};

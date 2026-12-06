import { useState } from "react";
import type { FormEvent } from "react";

import { usePanelClient, usePanelState } from "@/panel/context";
import { count } from "@/panel/count";
import { LocationView } from "@/panel/location-view";
import type { AppRow } from "@/protocol";

type Entrypoint = AppRow["entrypoints"][number];

/** The location text that opens an entrypoint in its own surface, when it has one. */
const locationOf = (entrypoint: Entrypoint): string | null =>
  entrypoint.surface === null ? null : `${entrypoint.surface}:${entrypoint.id}`;

const NavigateForm = ({
  app,
  example,
  location,
  onLocation,
}: {
  readonly app: string;
  readonly example: string | null;
  readonly location: string;
  readonly onLocation: (location: string) => void;
}) => {
  const client = usePanelClient();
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
          name="location"
          onChange={(event) => onLocation(event.currentTarget.value)}
          placeholder={
            example === null
              ? "Open a location"
              : `Open a location, e.g. ${example}`
          }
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
      {error === null ? null : (
        <div className="dd-error dd-form-error">{error}</div>
      )}
    </>
  );
};

const Entrypoints = ({
  entrypoints,
  onPick,
}: {
  readonly entrypoints: readonly Entrypoint[];
  readonly onPick: ((location: string) => void) | null;
}) => (
  <table className="dd-table">
    <thead>
      <tr>
        <th className="dd-fit">Id</th>
        <th>Surface</th>
      </tr>
    </thead>
    <tbody>
      {entrypoints.map((entrypoint) => {
        const location = locationOf(entrypoint);
        return (
          <tr key={entrypoint.id}>
            <td>
              {location === null || onPick === null ? (
                <span className="dd-name">{entrypoint.id}</span>
              ) : (
                <button
                  className="dd-name-button"
                  onClick={() => onPick(location)}
                  title={`Fill in ${location}`}
                  type="button"
                >
                  <span className="dd-name">{entrypoint.id}</span>
                </button>
              )}
            </td>
            <td className="dd-muted">{entrypoint.surface ?? "-"}</td>
          </tr>
        );
      })}
    </tbody>
  </table>
);

const AppView = ({ app }: { readonly app: AppRow }) => {
  const [location, setLocation] = useState("");
  const example = app.entrypoints.map(locationOf).find((text) => text !== null);
  return (
    <div className="dd-detail">
      <div className="dd-detail-head">
        <span className="dd-detail-title">{app.name}</span>
        <span className="dd-muted">
          {count(app.entrypoints.length, "entrypoint")}
        </span>
      </div>
      {app.canNavigate ? (
        <NavigateForm
          app={app.name}
          example={example ?? null}
          location={location}
          onLocation={setLocation}
        />
      ) : null}
      <div className="dd-scroll">
        <div className="dd-section-title">Current location</div>
        <LocationView value={app.location} />
        {app.entrypoints.length > 0 ? (
          <>
            <div className="dd-section-title">Entrypoints</div>
            <Entrypoints
              entrypoints={app.entrypoints}
              onPick={app.canNavigate ? setLocation : null}
            />
          </>
        ) : null}
      </div>
    </div>
  );
};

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
      {/* Keyed so each app keeps its own location field. */}
      <AppView app={app} key={app.name} />
    </div>
  );
};

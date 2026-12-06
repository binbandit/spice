import { useEffect, useState } from "react";

import type { StoreValue } from "@/panel/client";
import { usePanelClient, usePanelState } from "@/panel/context";
import { RefreshIcon } from "@/panel/icons";
import { FamilyBadge } from "@/panel/stores-page";
import { ValueTree } from "@/panel/value-tree";
import type { StoreRow } from "@/protocol";

type Read =
  | { readonly kind: "missing" }
  | { readonly kind: "failed"; readonly error: string }
  | { readonly kind: "value"; readonly value: StoreValue };

// A row's version and recompute count move with every commit or recompute: a live view re-reads when they do.
const changeKeyOf = (row: StoreRow | undefined): string =>
  row === undefined ? "gone" : `${row.version}:${row.recomputes ?? 0}`;

const StoreDetail = ({ name }: { readonly name: string }) => {
  const client = usePanelClient();
  const family = usePanelState(
    (state) =>
      state.snapshot.stores.find((store) => store.name === name)?.family
  );
  const changeKey = usePanelState((state) =>
    changeKeyOf(state.snapshot.stores.find((store) => store.name === name))
  );
  const [live, setLive] = useState(true);
  const [manual, setManual] = useState(0);
  const readKey = `${manual}:${live ? changeKey : "paused"}`;
  const [read, setRead] = useState<{
    readonly key: string;
    readonly result: Read;
  } | null>(null);

  useEffect(() => {
    let current = true;
    const load = async () => {
      let result: Read;
      try {
        const value = await client.readStore(name);
        result =
          value === null ? { kind: "missing" } : { kind: "value", value };
      } catch (error) {
        result = { error: String(error), kind: "failed" };
      }
      if (current) {
        setRead({ key: readKey, result });
      }
    };
    void load();
    return () => {
      current = false;
    };
  }, [client, name, readKey]);

  const result = read?.result ?? null;

  return (
    <div className="dd-detail">
      <div className="dd-detail-head">
        <span className="dd-detail-title">{name}</span>
        {family === undefined ? null : <FamilyBadge family={family} />}
        {result?.kind === "value" ? (
          <span className="dd-muted">
            {result.value.stale
              ? "stale, last computed value"
              : `version ${result.value.version}`}
          </span>
        ) : null}
        <span className="dd-spacer" />
        <label className="dd-check">
          <input
            checked={live}
            name="live"
            onChange={(event) => setLive(event.currentTarget.checked)}
            type="checkbox"
          />
          Live
        </label>
        <button
          aria-label="Read again"
          className="dd-button"
          onClick={() => setManual(manual + 1)}
          title="Read again"
          type="button"
        >
          <RefreshIcon />
        </button>
      </div>
      {result?.kind === "value" && result.value.truncated ? (
        <div className="dd-note">
          This value is large: parts of it were cut.
        </div>
      ) : null}
      <div className="dd-detail-body">
        {result?.kind === "value" ? (
          <ValueTree value={result.value.value} />
        ) : null}
        {result === null ? <span className="dd-muted">Reading…</span> : null}
        {result?.kind === "missing" ? (
          <span className="dd-muted">This store is gone.</span>
        ) : null}
        {result?.kind === "failed" ? (
          <span className="dd-error">{result.error}</span>
        ) : null}
      </div>
    </div>
  );
};

export const ValuesPage = ({
  search,
  selected,
  onSelect,
}: {
  readonly search: string;
  readonly selected: string | null;
  readonly onSelect: (name: string) => void;
}) => {
  const stores = usePanelState((state) => state.snapshot.stores);
  const query = search.trim().toLowerCase();
  const listed = stores
    .filter((row) => query === "" || row.name.toLowerCase().includes(query))
    .toSorted((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="dd-split">
      <nav aria-label="Stores" className="dd-list">
        {listed.map((row) => (
          <button
            aria-current={row.name === selected}
            className="dd-list-item"
            key={row.name}
            onClick={() => onSelect(row.name)}
            type="button"
          >
            <span className="dd-name">{row.name}</span>
            <span className="dd-faint">{row.version ?? "-"}</span>
          </button>
        ))}
        {listed.length === 0 ? <div className="dd-empty">No stores</div> : null}
      </nav>
      {selected === null ? (
        <div className="dd-empty">
          <div>
            <strong>Pick a store</strong>
            Its value is read on demand and stays live while selected.
          </div>
        </div>
      ) : (
        <StoreDetail key={selected} name={selected} />
      )}
    </div>
  );
};

import { usePanelState } from "@/panel/context";
import { countShown } from "@/panel/count";
import { baseName } from "@/panel/grouping";
import type { EdgeRow } from "@/protocol";

/** One edge as declared: every side this process registered (`todos#2` is a second side of `todos`). */
interface Edge {
  readonly name: string;
  readonly roles: readonly string[];
  readonly methods: readonly string[];
}

// An app in one realm can serve and bridge the same edge, so its sides fold into one row.
const foldEdges = (rows: readonly EdgeRow[]): readonly Edge[] => {
  const byName = new Map<
    string,
    { readonly roles: string[]; readonly methods: Set<string> }
  >();
  for (const row of rows) {
    const name = baseName(row.name);
    const edge = byName.get(name) ?? { methods: new Set(), roles: [] };
    edge.roles.push(row.role);
    for (const method of row.methods) {
      edge.methods.add(method);
    }
    byName.set(name, edge);
  }
  return [...byName]
    .map(([name, { methods, roles }]) => ({
      methods: [...methods],
      name,
      roles: roles.toSorted(),
    }))
    .toSorted((left, right) => left.name.localeCompare(right.name));
};

/** How many edges the page shows: sides of one edge count once. */
export const countEdges = (rows: readonly EdgeRow[]): number =>
  new Set(rows.map((row) => baseName(row.name))).size;

const matches = (edge: Edge, search: string) =>
  search === "" ||
  edge.name.toLowerCase().includes(search) ||
  edge.methods.some((method) => method.toLowerCase().includes(search));

export const EdgesPage = ({ search }: { readonly search: string }) => {
  const rows = usePanelState((state) => state.snapshot.edges);
  const edges = foldEdges(rows);
  const query = search.trim().toLowerCase();
  const shown = edges.filter((edge) => matches(edge, query));
  return (
    <div className="sd-page">
      <div className="sd-toolbar">
        <span className="sd-spacer" />
        <span>{countShown(shown.length, edges.length, "edge")}</span>
      </div>
      {shown.length === 0 ? (
        <div className="sd-empty">
          <div>
            <strong>No matching edges</strong>
            Search matches edge names and method names.
          </div>
        </div>
      ) : (
        <div className="sd-scroll">
          <table className="sd-table">
            <thead>
              <tr>
                <th className="sd-fit">Name</th>
                <th className="sd-fit">Sides</th>
                <th>Methods</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((edge) => (
                <tr key={edge.name}>
                  <td>
                    <span className="sd-name">{edge.name}</span>
                  </td>
                  <td>
                    <span className="sd-badges">
                      {edge.roles.map((role, index) => (
                        // A side can repeat (two bridges), so position is part of its identity.
                        // oxlint-disable-next-line react/no-array-index-key
                        <span className="sd-badge" data-tone={role} key={index}>
                          {role}
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className="sd-muted">
                    <span className="sd-name">{edge.methods.join(", ")}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

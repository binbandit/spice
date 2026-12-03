import { usePanelState } from "@/panel/context";
import { countShown } from "@/panel/count";
import type { EdgeRow } from "@/protocol";

const matches = (edge: EdgeRow, search: string) =>
  search === "" ||
  edge.name.includes(search) ||
  edge.methods.some((method) => method.includes(search));

export const EdgesPage = ({ search }: { readonly search: string }) => {
  const edges = usePanelState((state) => state.snapshot.edges);
  const shown = edges
    .filter((edge) => matches(edge, search))
    .toSorted((left, right) => left.name.localeCompare(right.name));
  return (
    <div className="dd-page">
      <div className="dd-toolbar">
        <span className="dd-spacer" />
        <span>{countShown(shown.length, edges.length, "edge")}</span>
      </div>
      {shown.length === 0 ? (
        <div className="dd-empty">
          <div>
            <strong>No matching edges</strong>
            Search matches edge names and method names.
          </div>
        </div>
      ) : (
        <div className="dd-scroll">
          <table className="dd-table">
            <thead>
              <tr>
                <th className="dd-fit">Name</th>
                <th className="dd-fit">Role</th>
                <th>Methods</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((edge) => (
                <tr key={edge.name}>
                  <td>
                    <span className="dd-name">{edge.name}</span>
                  </td>
                  <td>
                    <span className="dd-badge">{edge.role}</span>
                  </td>
                  <td className="dd-muted">
                    <span className="dd-name">{edge.methods.join(", ")}</span>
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

import { useState } from "react";

import { usePanelState } from "@/panel/context";
import { count } from "@/panel/count";
import { layoutGraph, neighborhood, nodeHeight } from "@/panel/graph-layout";
import type { GraphLayout, GraphNode } from "@/panel/graph-layout";

const focusOf = (
  name: string,
  focused: string | null,
  near: ReadonlySet<string> | null
): "self" | "near" | "far" | undefined => {
  if (focused === null || near === null) {
    return undefined;
  }
  if (name === focused) {
    return "self";
  }
  return near.has(name) ? "near" : "far";
};

// Same-origin sites read better as paths.
const shortSite = (site: string): string =>
  typeof location !== "undefined" && site.startsWith(location.origin)
    ? site.slice(location.origin.length + 1)
    : site;

const toneLabel: Record<GraphNode["tone"], string> = {
  declared: "declared",
  derived: "derived",
  named: "store",
  resource: "resource",
};

const Edges = ({
  layout,
  focused,
  near,
}: {
  readonly layout: GraphLayout;
  readonly focused: string | null;
  readonly near: ReadonlySet<string> | null;
}) => {
  const byName = new Map(layout.nodes.map((node) => [node.name, node]));
  return (
    <g>
      {layout.edges.map((edge) => {
        const from = byName.get(edge.from);
        const to = byName.get(edge.to);
        if (from === undefined || to === undefined) {
          return null;
        }
        const x1 = from.x + from.width;
        const y1 = from.y + nodeHeight / 2;
        const x2 = to.x - 6;
        const y2 = to.y + nodeHeight / 2;
        const bend = Math.max(24, (x2 - x1) / 2);
        const both = near !== null && near.has(edge.from) && near.has(edge.to);
        let focus: "near" | "far" | undefined;
        if (focused !== null) {
          focus = both ? "near" : "far";
        }
        return (
          <path
            className="sd-edge"
            d={`M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`}
            data-focus={focus}
            key={`${edge.from}->${edge.to}`}
            markerEnd="url(#sd-arrow)"
          />
        );
      })}
    </g>
  );
};

export const GraphPage = ({
  search,
  onOpen,
}: {
  readonly search: string;
  readonly onOpen: (name: string) => void;
}) => {
  const graphs = usePanelState((state) => state.snapshot.graphs);
  const stores = usePanelState((state) => state.snapshot.stores);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const layout = layoutGraph(graphs, stores);
  const query = search.trim().toLowerCase();
  const searched =
    query === ""
      ? null
      : (layout.nodes.find((node) => node.name.toLowerCase().includes(query))
          ?.name ?? null);
  const focused = hovered ?? selected ?? searched;
  const near = focused === null ? null : neighborhood(layout.edges, focused);
  const selectedNode =
    layout.nodes.find((node) => node.name === selected) ?? null;

  if (layout.nodes.length === 0) {
    return (
      <div className="sd-page">
        <div className="sd-empty">
          <div>
            <strong>No dependency graph</strong>
            Registries from createStores and derived stores with dependencies
            draw here.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="sd-page">
      <div className="sd-toolbar">
        {selectedNode === null ? (
          <span>
            {count(layout.nodes.length, "store")},{" "}
            {count(layout.edges.length, "link")}. Select a store to trace it.
          </span>
        ) : (
          <>
            <span className="sd-name sd-detail-title">{selectedNode.name}</span>
            <span className="sd-badge" data-tone={selectedNode.tone}>
              {toneLabel[selectedNode.tone]}
            </span>
            {selectedNode.site === null ? null : (
              <span className="sd-name sd-muted" title={selectedNode.site}>
                {shortSite(selectedNode.site)}
              </span>
            )}
            <span className="sd-spacer" />
            {selectedNode.tone === "declared" ? null : (
              <button
                className="sd-button sd-button-bordered"
                onClick={() => onOpen(selectedNode.name)}
                type="button"
              >
                View value
              </button>
            )}
            <button
              className="sd-button"
              onClick={() => setSelected(null)}
              type="button"
            >
              Clear
            </button>
          </>
        )}
      </div>
      <div className="sd-graph">
        <svg
          height={layout.height}
          role="img"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
        >
          <title>Store dependency graph</title>
          <defs>
            <marker
              id="sd-arrow"
              markerHeight="6"
              markerWidth="6"
              orient="auto"
              refX="0"
              refY="3"
              viewBox="0 0 6 6"
            >
              <path className="sd-arrow" d="M0,0 L6,3 L0,6 z" />
            </marker>
          </defs>
          <Edges focused={focused} layout={layout} near={near} />
          {layout.nodes.map((node) => (
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
            <g
              aria-label={node.name}
              className="sd-node"
              data-focus={focusOf(node.name, focused, near)}
              data-tone={node.tone}
              key={node.name}
              onClick={() =>
                setSelected(node.name === selected ? null : node.name)
              }
              onDoubleClick={() => onOpen(node.name)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  setSelected(node.name);
                }
              }}
              onMouseEnter={() => setHovered(node.name)}
              onMouseLeave={() => setHovered(null)}
              // SVG has no <button>: a focusable group with a role is the accessible equivalent.
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
              role="button"
              tabIndex={0}
              transform={`translate(${node.x},${node.y})`}
            >
              {node.site === null ? null : <title>{node.site}</title>}
              <rect
                className="sd-node-box"
                height={nodeHeight}
                rx="6"
                width={node.width}
              />
              <rect
                className="sd-node-bar"
                height={nodeHeight - 16}
                rx="1.5"
                width="3"
                x="8"
                y="8"
              />
              <text x="18" y="16">
                {node.name}
              </text>
              <text className="sd-node-kind" x="18" y="30">
                {toneLabel[node.tone]}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
};

// File-based navigation as a chart of waypoints over a dune field seen from straight above. Each screen folder
// is a waypoint; links are the flight paths between them, and a deep link flies in from off the chart. The
// folder tree beside it is docs/navigation.md's own; hovering a screen in either lights up the other (CSS only,
// across the stage).
import type { ReactNode } from "react";

import { aerial } from "@/lib/terrain";

interface Waypoint {
  readonly key: string;
  readonly id: string;
  readonly path: string;
  readonly x: number;
  readonly y: number;
}

interface Chart {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly waypoints: readonly Waypoint[];
  /** The deep link's entry point at the chart edge, and its label position. */
  readonly inbound: readonly [number, number];
  readonly inboundLabel: readonly [number, number];
}

// The screens of docs/navigation.md's example tree, with the ids its comments give them.
const SCREENS = {
  archive: {
    id: "view:notes/archive",
    key: "archive",
    path: "notes/workspace/archive",
  },
  notes: { id: "view:notes", key: "notes", path: "notes/workspace" },
  settings: {
    id: "overlay:settings",
    key: "settings",
    path: "settings/overlay",
  },
} as const;

const wide: Chart = {
  height: 560,
  inbound: [-10, 470],
  inboundLabel: [40, 446],
  seed: 21,
  waypoints: [
    { ...SCREENS.notes, x: 420, y: 300 },
    { ...SCREENS.archive, x: 760, y: 130 },
    { ...SCREENS.settings, x: 900, y: 420 },
  ],
  width: 1200,
};

const tall: Chart = {
  height: 760,
  inbound: [-10, 120],
  inboundLabel: [24, 92],
  seed: 29,
  waypoints: [
    { ...SCREENS.notes, x: 200, y: 300 },
    { ...SCREENS.archive, x: 330, y: 520 },
    { ...SCREENS.settings, x: 140, y: 660 },
  ],
  width: 600,
};

const DEEP_LINK = "acme://app/v1/open?id=note-7";

const at = (waypoint: Waypoint) => [waypoint.x, waypoint.y] as const;

const curve = (
  from: readonly [number, number],
  to: readonly [number, number],
  lean: number
) => {
  const mx = (from[0] + to[0]) / 2;
  const my = (from[1] + to[1]) / 2;
  // Bow the path sideways by `lean`, perpendicular to the straight line.
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy) || 1;
  return `M${from[0]} ${from[1]}Q${mx - (dy / length) * lean} ${my + (dx / length) * lean} ${to[0]} ${to[1]}`;
};

const ChartMap = ({
  chart,
  className,
}: {
  readonly chart: Chart;
  readonly className: string;
}) => {
  const field = aerial({
    height: chart.height,
    seed: chart.seed,
    spacing: 64,
    width: chart.width,
  });
  const [notes, archive, settings] = chart.waypoints;
  if (notes === undefined || archive === undefined || settings === undefined) {
    return null;
  }
  const flights = [
    { d: curve(chart.inbound, at(notes), 60), key: "notes", kind: "deep" },
    { d: curve(at(notes), at(archive), -50), key: "archive", kind: "link" },
    { d: curve(at(notes), at(settings), 40), key: "settings", kind: "link" },
  ];
  return (
    <svg
      aria-hidden="true"
      className={`chart ${className}`}
      data-smil="2.2"
      viewBox={`0 0 ${chart.width} ${chart.height}`}
    >
      <rect
        className="chart-ground"
        height={chart.height}
        width={chart.width}
      />
      <path className="chart-shade" d={field.shade} />
      <path className="chart-crest" d={field.crests} />
      {flights.map((flight) => (
        <path
          className={`chart-flight chart-flight-${flight.kind}`}
          d={flight.d}
          data-wp={flight.key}
          id={`${className}-${flight.key}`}
          key={flight.key}
        />
      ))}
      <text
        className="chart-link-label"
        x={chart.inboundLabel[0]}
        y={chart.inboundLabel[1]}
      >
        {DEEP_LINK}
      </text>
      {/* The craft itself, flying the deep link in and on to the archive. */}
      <g className="chart-craft">
        <path d="M0-9C2-9 3-5 3-2V7L0 12-3 7V-2C-3-5-2-9 0-9ZM3-1 13-6 14-3 3 2ZM-3-1-13-6-14-3-3 2ZM3 4 12 6 11 9 3 7ZM-3 4-12 6-11 9-3 7Z" />
        <animateMotion
          dur="7s"
          keyPoints="0;1;1"
          keyTimes="0;0.55;1"
          repeatCount="indefinite"
          rotate="auto"
        >
          <mpath href={`#${className}-notes`} />
        </animateMotion>
      </g>
      {chart.waypoints.map((waypoint) => (
        <g
          className="chart-waypoint"
          data-wp={waypoint.key}
          key={waypoint.key}
          transform={`translate(${waypoint.x} ${waypoint.y})`}
        >
          <circle className="chart-waypoint-halo" r="30" />
          <path
            className="chart-waypoint-mark"
            d="M0-14 4-4 14 0 4 4 0 14-4 4-14 0-4-4Z"
          />
          <text className="chart-waypoint-id" x="22" y="-4">
            {waypoint.id}
          </text>
          <text className="chart-waypoint-path" x="22" y="14">
            {waypoint.path}
          </text>
        </g>
      ))}
    </svg>
  );
};

/** Which screen a line of the folder tree belongs to, by its folder. */
const screenOf = (line: string) => {
  if (line.includes("archive/")) {
    return "archive";
  }
  if (line.includes("overlay/")) {
    return "settings";
  }
  return line.includes("workspace/") ? "notes" : undefined;
};

/**
 * Which screen each line of the tree belongs to: a screen's folder and everything under it, until the next
 * screen or a new top-level feature folder.
 */
const ownersOf = (tree: readonly string[]) => {
  const owners: (string | undefined)[] = [];
  let owner: string | undefined;
  for (const line of tree) {
    const indent = line.length - line.trimStart().length;
    const featureFolder = line.trim().endsWith("/") && indent <= 2;
    owner = screenOf(line) ?? (featureFolder ? undefined : owner);
    owners.push(owner);
  }
  return owners;
};

/** docs/navigation.md's folder tree, each line tagged with the screen it belongs to. */
export const ScreenTree = ({ tree }: { readonly tree: readonly string[] }) => {
  // The docs pad comments to a wide column; pull them in to two spaces past the longest path.
  const split = tree.map((line) => {
    const hash = line.indexOf("# ");
    return hash === -1
      ? { code: line, comment: undefined }
      : { code: line.slice(0, hash).trimEnd(), comment: line.slice(hash) };
  });
  const owners = ownersOf(tree);
  const column =
    Math.max(
      ...split
        .filter((line) => line.comment !== undefined)
        .map((line) => line.code.length)
    ) + 2;
  const rows: ReactNode[] = tree.map((line, index) => {
    const { code, comment } = split[index] ?? {
      code: line,
      comment: undefined,
    };
    return (
      <span className="chart-tree-line" data-wp={owners[index]} key={index}>
        {comment === undefined ? code : code.padEnd(column)}
        {comment === undefined ? null : (
          <span className="chart-tree-comment">{comment}</span>
        )}
        {"\n"}
      </span>
    );
  });
  return (
    <pre aria-label="The screen folders" className="chart-tree">
      {rows}
    </pre>
  );
};

export const TerrainChart = () => (
  <div className="chart-sheet">
    <ChartMap chart={wide} className="chart-wide" />
    <ChartMap chart={tall} className="chart-tall" />
  </div>
);

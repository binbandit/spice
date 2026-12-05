// File-based navigation as a chart of waypoints over a dune field seen from straight above. Each screen folder
// is a waypoint; links are the flight paths between them, and a deep link flies in from off the chart. The
// folder tree beside it is docs/navigation.md's own; hovering a screen in either lights up the other (CSS only,
// across the stage).
import { wrapWords } from "@/lib/readme";
import { aerial } from "@/lib/terrain";

interface Label {
  readonly x: number;
  readonly y: number;
  readonly anchor?: "start" | "middle" | "end";
}

interface Waypoint {
  readonly key: string;
  readonly id: string;
  readonly path: string;
  readonly x: number;
  readonly y: number;
  /** Where the id starts, relative to the waypoint, on the side its flights leave clear. */
  readonly label: Label;
}

interface Chart {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  /** Baseline to baseline within a label, in chart units. */
  readonly step: number;
  readonly waypoints: readonly Waypoint[];
  /** The deep link's entry point at the chart edge, and where its URL is written. */
  readonly inbound: readonly [number, number];
  readonly inboundLabel: Label;
  /** How far each link bows off the straight line: the deep link, then to the archive and to settings. */
  readonly leans: readonly [number, number, number];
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
  inboundLabel: { x: 30, y: 504 },
  leans: [60, -50, 40],
  seed: 21,
  step: 18,
  waypoints: [
    {
      ...SCREENS.notes,
      label: { anchor: "end", x: -24, y: -26 },
      x: 420,
      y: 300,
    },
    { ...SCREENS.archive, label: { x: 22, y: -4 }, x: 760, y: 130 },
    { ...SCREENS.settings, label: { x: 22, y: -4 }, x: 900, y: 420 },
  ],
  width: 1200,
};

// On a phone: the link comes in at the top left, the notes screen sits left, the archive right and settings low
// on the left. Every label starts on one column (x = 158), clear of the lines.
const tall: Chart = {
  height: 820,
  inbound: [-10, 120],
  inboundLabel: { x: 40, y: 98 },
  leans: [40, -40, -40],
  seed: 29,
  step: 28,
  waypoints: [
    { ...SCREENS.notes, label: { x: 38, y: -36 }, x: 120, y: 300 },
    { ...SCREENS.archive, label: { x: -312, y: 52 }, x: 470, y: 520 },
    { ...SCREENS.settings, label: { x: 28, y: -6 }, x: 130, y: 700 },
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
  const [deep, toArchive, toSettings] = chart.leans;
  const flights = [
    { d: curve(chart.inbound, at(notes), deep), key: "notes", kind: "deep" },
    {
      d: curve(at(notes), at(archive), toArchive),
      key: "archive",
      kind: "link",
    },
    {
      d: curve(at(notes), at(settings), toSettings),
      key: "settings",
      kind: "link",
    },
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
      {/* The craft itself, flying the deep link in to the notes screen. */}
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
        </g>
      ))}
      {/* Words last, on a halo of the ground, so no line or craft runs through them. */}
      <text
        className="chart-link-label"
        textAnchor={chart.inboundLabel.anchor}
        x={chart.inboundLabel.x}
        y={chart.inboundLabel.y}
      >
        {DEEP_LINK}
      </text>
      {chart.waypoints.map((waypoint) => (
        <g
          data-wp={waypoint.key}
          key={waypoint.key}
          textAnchor={waypoint.label.anchor}
          transform={`translate(${waypoint.x} ${waypoint.y})`}
        >
          <text
            className="chart-waypoint-id"
            x={waypoint.label.x}
            y={waypoint.label.y}
          >
            {waypoint.id}
          </text>
          <text
            className="chart-waypoint-path"
            x={waypoint.label.x}
            y={waypoint.label.y + chart.step}
          >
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

/** How wide the tree may run, in characters: longer comments wrap under themselves, so it fits a desktop card. */
const TREE_COLUMNS = 62;

/** One printed line of the tree: a path, its comment, and the screen it belongs to. */
interface TreeRow {
  readonly code: string;
  readonly comment: string | undefined;
  readonly owner: string | undefined;
}

/** docs/navigation.md's folder tree, each line tagged with the screen it belongs to. */
export const ScreenTree = ({ tree }: { readonly tree: readonly string[] }) => {
  const owners = ownersOf(tree);
  const split = tree.map((line, index): TreeRow => {
    const hash = line.indexOf("# ");
    return {
      code: hash === -1 ? line : line.slice(0, hash).trimEnd(),
      comment: hash === -1 ? undefined : line.slice(hash + 2),
      owner: owners[index],
    };
  });
  // The docs pad comments to a wide column; pull them in to two spaces past the longest path.
  const column =
    Math.max(
      ...split.flatMap((line) =>
        line.comment === undefined ? [] : [line.code.length]
      )
    ) + 2;
  const rows = split.flatMap(({ code, comment, owner }): TreeRow[] =>
    comment === undefined
      ? [{ code, comment, owner }]
      : wrapWords(comment, TREE_COLUMNS - column - 2).map((part, index) => ({
          code: (index === 0 ? code : "").padEnd(column),
          comment: `# ${part}`,
          owner,
        }))
  );
  return (
    <figure aria-label="The screen folders" className="chart-tree">
      <pre>
        {rows.map((row, index) => (
          <span className="chart-tree-line" data-wp={row.owner} key={index}>
            {row.code}
            {row.comment === undefined ? null : (
              <span className="chart-tree-comment">{row.comment}</span>
            )}
            {"\n"}
          </span>
        ))}
      </pre>
    </figure>
  );
};

export const TerrainChart = () => (
  <div className="chart-sheet">
    <ChartMap chart={wide} className="chart-wide" />
    <ChartMap chart={tall} className="chart-tall" />
  </div>
);

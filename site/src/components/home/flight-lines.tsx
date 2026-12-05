// Typed RPC edges as flight lines over a generated topographic map: the UI at base, routes out to a worker, a
// main process and a Rust core, each labelled with the transport that flies it. Requests go out and replies
// come back along the same line (SVG animateMotion: no script; `Live` pauses it off screen).
//
// Two sheets, because a phone is not a narrow desktop: the wide one spreads the stations across the map, the
// tall one stacks them down a spine with the routes bowing out to the left and every label on the right. Text
// is drawn after every line and packet, on a halo of the map's own color, and placed clear of the routes.
import { contours } from "@/lib/terrain";

type Point = readonly [number, number];

interface Label {
  readonly x: number;
  readonly y: number;
  readonly anchor?: "start" | "middle" | "end";
}

interface Station {
  readonly id: "ui" | "worker" | "main" | "core";
  readonly name: string;
  readonly detail: string;
  readonly at: Point;
  /** Where the name starts, relative to the station; the detail sits a line below. */
  readonly label: Label;
}

interface Route {
  readonly to: Station["id"];
  readonly transport: string;
  readonly crosses: string;
  /** The curve's two control points, from the UI to the station. */
  readonly via: readonly [Point, Point];
  readonly label: Label;
  readonly period: number;
}

interface Sheet {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  /** Baseline to baseline within a label, in sheet units. */
  readonly step: number;
  readonly stations: readonly Station[];
  readonly routes: readonly Route[];
  /** transport-memory: a loop out of the UI and back. */
  readonly loop: {
    readonly via: readonly [Point, Point];
    readonly label: Label;
  };
  readonly scale: boolean;
}

// Stations and routes from docs/rpc.md: the transports and what they carry.
const ROUTES = {
  core: {
    crosses: "JSON",
    period: 3.8,
    to: "core",
    transport: "transport-tauri + orni-edge",
  },
  main: {
    crosses: "structured clones",
    period: 2.6,
    to: "main",
    transport: "transport-message-port",
  },
  worker: {
    crosses: "structured clones",
    period: 3.2,
    to: "worker",
    transport: "transport-message-port",
  },
} as const;

const STATIONS = {
  core: { detail: "Tauri 2", id: "core", name: "Rust core" },
  main: {
    detail: "Electron, worker_threads",
    id: "main",
    name: "Main process",
  },
  ui: { detail: "Webview or renderer", id: "ui", name: "UI" },
  worker: { detail: "Web worker", id: "worker", name: "Worker" },
} as const;

const wide: Sheet = {
  height: 600,
  loop: {
    label: { anchor: "middle", x: 214, y: 228 },
    via: [
      [174, 230],
      [124, 330],
    ],
  },
  routes: [
    {
      ...ROUTES.worker,
      label: { anchor: "middle", x: 610, y: 104 },
      via: [
        [470, 170],
        [760, 120],
      ],
    },
    {
      ...ROUTES.main,
      label: { anchor: "middle", x: 626, y: 343 },
      via: [
        [480, 300],
        [780, 318],
      ],
    },
    {
      ...ROUTES.core,
      label: { anchor: "middle", x: 712, y: 534 },
      via: [
        [420, 470],
        [700, 500],
      ],
    },
  ],
  scale: true,
  seed: 5,
  stations: [
    { ...STATIONS.ui, at: [300, 300], label: { anchor: "end", x: -30, y: 50 } },
    { ...STATIONS.worker, at: [900, 130], label: { x: 23, y: -3 } },
    { ...STATIONS.main, at: [930, 318], label: { x: 23, y: -3 } },
    { ...STATIONS.core, at: [880, 500], label: { x: 23, y: -3 } },
  ],
  step: 18,
  width: 1200,
};

// The spine runs down x = 110; each station's block on the right reads name, detail, then the route that
// reaches it.
const SPINE = 110;
const tallStation = (
  station: (typeof STATIONS)[keyof typeof STATIONS],
  y: number
): Station => ({
  ...station,
  at: [SPINE, y],
  label: { x: 35, y: -4 },
});
const tallRoute = (
  route: (typeof ROUTES)[keyof typeof ROUTES],
  y: number,
  bow: number
): Route => ({
  ...route,
  label: { x: SPINE + 35, y: y + 57 },
  via: [
    [bow, 150 + (y - 150) * 0.35],
    [bow, 150 + (y - 150) * 0.8],
  ],
});

const tall: Sheet = {
  height: 950,
  loop: {
    label: { x: 152, y: 72 },
    via: [
      [50, 50],
      [170, 50],
    ],
  },
  routes: [
    tallRoute(ROUTES.worker, 390, 96),
    tallRoute(ROUTES.main, 610, 30),
    tallRoute(ROUTES.core, 830, -15),
  ],
  scale: false,
  seed: 9,
  stations: [
    { ...STATIONS.ui, at: [SPINE, 150], label: { x: 35, y: -4 } },
    tallStation(STATIONS.worker, 390),
    tallStation(STATIONS.main, 610),
    tallStation(STATIONS.core, 830),
  ],
  step: 27,
  width: 600,
};

const curve = (from: Point, [c1, c2]: readonly [Point, Point], to: Point) =>
  `M${from[0]} ${from[1]}C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${to[0]} ${to[1]}`;

/** A two-line label: the first line in the route's color, the second quieter. */
const RouteLabel = ({
  label,
  lines,
  step,
}: {
  readonly label: Label;
  readonly lines: readonly [string, string];
  readonly step: number;
}) => (
  <text
    className="topo-route-label"
    textAnchor={label.anchor}
    x={label.x}
    y={label.y}
  >
    <tspan>{lines[0]}</tspan>
    <tspan dy={step} x={label.x}>
      {lines[1]}
    </tspan>
  </text>
);

const TopoMap = ({
  sheet,
  className,
}: {
  readonly sheet: Sheet;
  readonly className: string;
}) => {
  const lines = contours({
    cell: 12,
    height: sheet.height,
    levels: 15,
    scale: 280,
    seed: sheet.seed,
    width: sheet.width,
  });
  const ui = sheet.stations.find((station) => station.id === "ui");
  if (ui === undefined) {
    return null;
  }
  const routes = sheet.routes.flatMap((route) => {
    const to = sheet.stations.find((station) => station.id === route.to);
    return to === undefined
      ? []
      : [
          {
            ...route,
            d: curve(ui.at, route.via, to.at),
            id: `${className}-${route.to}`,
          },
        ];
  });
  const loopId = `${className}-loop`;
  return (
    <svg
      aria-hidden="true"
      className={`topo ${className}`}
      data-smil="1.4"
      viewBox={`0 0 ${sheet.width} ${sheet.height}`}
    >
      <g className="topo-contours">
        {lines.map((line, index) => (
          <path
            className={line.index ? "topo-index" : undefined}
            d={line.d}
            key={index}
          />
        ))}
      </g>
      {/* Graticule ticks along the sheet edge, like a printed chart. */}
      <g className="topo-ticks">
        {Array.from(
          { length: Math.floor(sheet.width / 100) + 1 },
          (_, index) => (
            <path
              d={`M${index * 100} 0v8M${index * 100} ${sheet.height}v-8`}
              key={`x${index}`}
            />
          )
        )}
        {Array.from(
          { length: Math.floor(sheet.height / 100) + 1 },
          (_, index) => (
            <path
              d={`M0 ${index * 100}h8M${sheet.width} ${index * 100}h-8`}
              key={`y${index}`}
            />
          )
        )}
      </g>

      {/* Lines, then what flies along them, then every word on top. */}
      <path
        className="topo-route topo-loop"
        d={curve(ui.at, sheet.loop.via, ui.at)}
        id={loopId}
      />
      {routes.map((route) => (
        <path className="topo-route" d={route.d} id={route.id} key={route.id} />
      ))}
      {routes.map((route) => (
        <g key={route.id}>
          {/* A request flies out; its reply comes back after it, on the same line, in order. */}
          <path className="topo-packet topo-request" d="M-7 0 0-5 7 0 0 5Z">
            <animateMotion
              dur={`${route.period}s`}
              repeatCount="indefinite"
              rotate="auto"
            >
              <mpath href={`#${route.id}`} />
            </animateMotion>
          </path>
          <circle className="topo-packet topo-reply" r="4.5">
            <animateMotion
              begin={`${route.period / 2}s`}
              dur={`${route.period}s`}
              keyPoints="1;0"
              keyTimes="0;1"
              repeatCount="indefinite"
            >
              <mpath href={`#${route.id}`} />
            </animateMotion>
          </circle>
        </g>
      ))}
      <circle className="topo-packet topo-request" r="4">
        <animateMotion dur="2.2s" repeatCount="indefinite">
          <mpath href={`#${loopId}`} />
        </animateMotion>
      </circle>

      {sheet.stations.map((station) => (
        <g
          className="topo-station"
          key={station.id}
          transform={`translate(${station.at[0]} ${station.at[1]})`}
        >
          <circle
            className="topo-station-ring"
            r={station.id === "ui" ? 22 : 15}
          />
          <circle
            className="topo-station-dot"
            r={station.id === "ui" ? 7 : 5}
          />
          <text
            className="topo-station-name"
            textAnchor={station.label.anchor}
            x={station.label.x}
            y={station.label.y}
          >
            {station.name}
          </text>
          <text
            className="topo-station-detail"
            textAnchor={station.label.anchor}
            x={station.label.x}
            y={station.label.y + sheet.step}
          >
            {station.detail}
          </text>
        </g>
      ))}
      <RouteLabel
        label={sheet.loop.label}
        lines={["transport-memory", "tests, one realm"]}
        step={sheet.step}
      />
      {routes.map((route) => (
        <RouteLabel
          key={route.id}
          label={route.label}
          lines={[route.transport, route.crosses]}
          step={sheet.step}
        />
      ))}
      {sheet.scale ? (
        <g
          className="topo-scale"
          transform={`translate(${sheet.width - 230} ${sheet.height - 40})`}
        >
          <path d="M0 0h160M0-6v12M80-4v8M160-6v12" />
          <text x="0" y="-12">
            One task, one message
          </text>
        </g>
      ) : null}
    </svg>
  );
};

export const FlightLinesMap = () => (
  <div className="topo-sheet">
    <TopoMap className="topo-wide" sheet={wide} />
    <TopoMap className="topo-tall" sheet={tall} />
  </div>
);

// Typed RPC edges as flight lines over a generated topographic map: the UI at base, routes out to a worker, a
// main process and a Rust core, each labelled with the transport that flies it. Requests go out and replies
// come back along the same line (SVG animateMotion: no script; `Live` pauses it off screen).
import { contours } from "@/lib/terrain";

interface Station {
  readonly id: string;
  readonly name: string;
  readonly detail: string;
  readonly x: number;
  readonly y: number;
}

interface Route {
  readonly to: string;
  readonly transport: string;
  readonly crosses: string;
  /** Control points for the curve from the UI, as offsets that bend the line. */
  readonly bend: readonly [number, number];
  readonly label: readonly [number, number];
  readonly period: number;
}

interface Sheet {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly stations: readonly Station[];
  readonly routes: readonly Route[];
  readonly loop: readonly [number, number];
}

// Stations and routes from docs/rpc.md: the transports and what they carry.
const ROUTES = {
  core: { crosses: "JSON", transport: "transport-tauri + orni-edge" },
  main: { crosses: "structured clones", transport: "transport-message-port" },
  worker: { crosses: "structured clones", transport: "transport-message-port" },
} as const;

const wide: Sheet = {
  height: 600,
  loop: [214, 300],
  routes: [
    {
      ...ROUTES.worker,
      bend: [120, -150],
      label: [560, 168],
      period: 3.2,
      to: "worker",
    },
    {
      ...ROUTES.main,
      bend: [160, 0],
      label: [610, 300],
      period: 2.6,
      to: "main",
    },
    {
      ...ROUTES.core,
      bend: [140, 170],
      label: [580, 470],
      period: 3.8,
      to: "core",
    },
  ],
  seed: 5,
  stations: [
    { detail: "Webview or renderer", id: "ui", name: "UI", x: 300, y: 300 },
    { detail: "Web worker", id: "worker", name: "Worker", x: 900, y: 130 },
    {
      detail: "Electron, worker_threads",
      id: "main",
      name: "Main process",
      x: 930,
      y: 318,
    },
    { detail: "Tauri 2", id: "core", name: "Rust core", x: 880, y: 500 },
  ],
  width: 1200,
};

const tall: Sheet = {
  height: 820,
  loop: [150, 112],
  routes: [
    {
      ...ROUTES.worker,
      bend: [-170, 120],
      label: [40, 330],
      period: 3.2,
      to: "worker",
    },
    {
      ...ROUTES.main,
      bend: [150, 160],
      label: [300, 420],
      period: 2.6,
      to: "main",
    },
    {
      ...ROUTES.core,
      bend: [-40, 260],
      label: [250, 680],
      period: 3.8,
      to: "core",
    },
  ],
  seed: 9,
  stations: [
    { detail: "Webview or renderer", id: "ui", name: "UI", x: 300, y: 140 },
    { detail: "Web worker", id: "worker", name: "Worker", x: 70, y: 470 },
    {
      detail: "Electron, worker_threads",
      id: "main",
      name: "Main process",
      x: 300,
      y: 580,
    },
    { detail: "Tauri 2", id: "core", name: "Rust core", x: 200, y: 750 },
  ],
  width: 600,
};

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
    if (to === undefined) {
      return [];
    }
    const [bx, by] = route.bend;
    const d = `M${ui.x} ${ui.y}C${ui.x + bx} ${ui.y + by} ${to.x - bx * 0.6} ${to.y - by * 0.2} ${to.x} ${to.y}`;
    return [{ ...route, d, id: `${className}-${route.to}` }];
  });
  const [lx, ly] = sheet.loop;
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
      <path
        className="topo-route topo-loop"
        d={`M${ui.x} ${ui.y}C${lx - 40} ${ly - 70} ${lx - 90} ${ly + 30} ${ui.x} ${ui.y}`}
        id={`${className}-loop`}
      />
      <text className="topo-route-label" x={lx - 74} y={ly - 46}>
        <tspan>transport-memory</tspan>
        <tspan dy="17" x={lx - 74}>
          tests, one realm
        </tspan>
      </text>
      {routes.map((route) => (
        <g key={route.id}>
          <path className="topo-route" d={route.d} id={route.id} />
          <text
            className="topo-route-label"
            x={route.label[0]}
            y={route.label[1]}
          >
            <tspan>{route.transport}</tspan>
            <tspan dy="17" x={route.label[0]}>
              {route.crosses}
            </tspan>
          </text>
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
          <mpath href={`#${className}-loop`} />
        </animateMotion>
      </circle>
      {sheet.stations.map((station) => (
        <g
          className="topo-station"
          key={station.id}
          transform={`translate(${station.x} ${station.y})`}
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
            x={station.id === "ui" ? 30 : 23}
            y="-3"
          >
            {station.name}
          </text>
          <text
            className="topo-station-detail"
            x={station.id === "ui" ? 30 : 23}
            y="15"
          >
            {station.detail}
          </text>
        </g>
      ))}
      <g
        className="topo-scale"
        transform={`translate(${sheet.width - 230} ${sheet.height - 40})`}
      >
        <path d="M0 0h160M0-6v12M80-4v8M160-6v12" />
        <text x="0" y="-12">
          One task, one message
        </text>
      </g>
    </svg>
  );
};

export const FlightLinesMap = () => (
  <div className="topo-sheet">
    <TopoMap className="topo-wide" sheet={wide} />
    <TopoMap className="topo-tall" sheet={tall} />
  </div>
);

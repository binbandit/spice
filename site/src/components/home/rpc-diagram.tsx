// Where an edge can run (docs/rpc.md): the UI's typed client reaches each backend directly, over the transport
// that suits it, and transport-memory loops back into the UI for tests. Lines draw in when the diagram scrolls
// into view (home.css); `pathLength` makes every line the same length for that.
import { Reveal } from "@/components/home/reveal";

const DRAW_LENGTH = 220;

/** Lane rows, where each backend sits; the UI's link leaves at y = 207 and fans out along x = 201. */
const BACKENDS = [
  {
    carries: "structured clones",
    details: ["(web worker)"],
    name: "Worker",
    transport: "transport-message-port",
    y: 123,
  },
  {
    carries: "structured clones",
    details: ["Electron", "worker_threads"],
    name: "Main process",
    transport: "transport-message-port",
    y: 207,
  },
  {
    carries: "JSON",
    details: ["(Tauri 2)"],
    name: "Rust core",
    transport: "transport-tauri + spice-edge",
    y: 291,
  },
] as const;

const UI_Y = 207;
const BUS_X = 201;
const NODE_HEIGHT = 64;

const routeTo = (y: number) =>
  y === UI_Y ? `M166 ${UI_Y}H446` : `M166 ${UI_Y}H${BUS_X}V${y}H446`;

const Cell = ({
  heading,
  x,
}: {
  readonly heading: string;
  readonly x: number;
}) => (
  <>
    <rect className="diag-cell" height="346" rx="5" width="192" x={x} y="0" />
    <text className="diag-heading" textAnchor="end" x={x + 180} y="20">
      {heading}
    </text>
  </>
);

export const RpcDiagram = () => (
  <Reveal className="transport-wrap">
    <div className="transport-frame">
      <svg
        aria-label="The UI's typed client reaches a worker and a main process over transport-message-port and a Rust core over transport-tauri; in tests, transport-memory loops back into the UI"
        className="transport-svg"
        fill="none"
        role="img"
        viewBox="0 0 612 346"
      >
        <Cell heading="UI" x={0} />
        <Cell heading="TRANSPORT" x={210} />
        <Cell heading="BACKEND" x={420} />

        {/* In tests, one realm: the request goes up into transport-memory and the reply comes back down. */}
        <rect
          className="diag-node"
          height="54"
          rx="5"
          width="140"
          x="26"
          y="48"
        />
        <text className="diag-name" textAnchor="middle" x="96" y="71">
          transport-memory
        </text>
        <text className="diag-detail" textAnchor="middle" x="96" y="88">
          (tests, one realm)
        </text>
        <path
          className="diag-link diag-draw-line"
          d="M74 176V102"
          pathLength={DRAW_LENGTH}
        />
        <text className="diag-detail" textAnchor="end" x="66" y="142">
          request
        </text>
        <path className="diag-loop" d="M118 102V176" />
        <text className="diag-detail" x="126" y="142">
          reply
        </text>

        <rect
          className="diag-node"
          height="62"
          rx="5"
          width="140"
          x="26"
          y="176"
        />
        <text className="diag-name" textAnchor="middle" x="96" y="203">
          Webview / Renderer
        </text>
        <text className="diag-detail" textAnchor="middle" x="96" y="220">
          typed client
        </text>

        {BACKENDS.map((backend, index) => (
          <path
            className="diag-link diag-draw-line"
            d={routeTo(backend.y)}
            key={backend.name}
            pathLength={DRAW_LENGTH}
            style={{ transitionDelay: `${(index + 1) * 150}ms` }}
          />
        ))}

        {BACKENDS.map((backend) => {
          const top = backend.y - NODE_HEIGHT / 2;
          // Two lines sit a little lower than three, so each block is centered in its node.
          const first = top + (backend.details.length === 1 ? 28 : 25);
          return (
            <g key={backend.name}>
              <text
                className="diag-detail"
                textAnchor="middle"
                x="306"
                y={backend.y - 7}
              >
                {backend.transport}
              </text>
              <text
                className="diag-detail diag-quiet"
                textAnchor="middle"
                x="306"
                y={backend.y + 15}
              >
                {backend.carries}
              </text>
              <rect
                className="diag-node"
                height={NODE_HEIGHT}
                rx="5"
                width="140"
                x="446"
                y={top}
              />
              <text className="diag-name" textAnchor="middle" x="516" y={first}>
                {backend.name}
              </text>
              {backend.details.map((detail, line) => (
                <text
                  className={
                    line === 0 ? "diag-detail" : "diag-detail diag-quiet"
                  }
                  key={detail}
                  textAnchor="middle"
                  x="516"
                  y={
                    first + (backend.details.length === 1 ? 17 : 15 + line * 14)
                  }
                >
                  {detail}
                </text>
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  </Reveal>
);

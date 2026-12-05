// The Keel Pod mark rebuilt as a craft that flies. The mark is a plan view in a 128-unit box; here the pod and
// each of the four wings are separate planes in a CSS 3D frame, every wing hinged at its root, so a beat is a
// real rotation the compositor runs (no script, no repaint). Wing paths are in each wing's own space, root at x 0.
import { useId } from "react";
import type { CSSProperties } from "react";

const POD =
  "M64 12C70 12 73 22 73 32 73 37 72 41 72 44V80L64 116 56 80V44C56 41 55 37 55 32 55 22 58 12 64 12Z";
const CANOPY = "M60 26 68 23V30L60 33Z";

interface WingShape {
  /** Where the root sits in the mark's box, and the wing's own box. */
  readonly top: number;
  readonly height: number;
  readonly width: number;
  readonly membrane: string;
  readonly spar: string;
  readonly veins: string;
  /** The dark cell near the tip that real dragonfly wings carry. */
  readonly cell: string;
  readonly light: readonly [number, number];
}

const fore: WingShape = {
  cell: "M37 31.5 44 28.8 44.6 31.9 37.6 34.4Z",
  height: 33,
  light: [47, 33],
  membrane: "M0 44 44 27 48 30V39L0 58Z",
  spar: "M0 45 44.5 27.6 48 30.4",
  top: 26,
  veins: "M0 50.5 47.6 34M0 54.5 47.6 37.6M16 39 13.5 52.6M31 33.5 29 46.8",
  width: 49,
};

const hind: WingShape = {
  cell: "M37.5 72.4 45.2 73.6 44.2 76.4 36.8 75.2Z",
  height: 20,
  light: [47, 74],
  membrane: "M0 66 48 72 42 84 0 80Z",
  spar: "M0 66.6 47.6 72.6",
  top: 65,
  veins: "M0 71.5 45.4 77M0 76 43.4 81M18 68.5 17 81.5",
  width: 49,
};

const box = (value: number) => `${(value / 128) * 100}%`;

type Side = "left" | "right";
type Pair = "fore" | "hind";

/** The blur trail: the wing a few milliseconds ago, fainter each step back. */
const TRAIL = [0, 1, 2] as const;

const Wing = ({
  pair,
  side,
  lights,
}: {
  readonly pair: Pair;
  readonly side: Side;
  readonly lights: boolean;
}) => {
  const shape = pair === "fore" ? fore : hind;
  const style: CSSProperties = {
    height: box(shape.height),
    left: side === "right" ? box(72) : box(56 - shape.width),
    top: box(shape.top),
    width: box(shape.width),
  };
  return TRAIL.map((step) => (
    <div
      aria-hidden="true"
      className={`craft-wing craft-wing-${side} craft-wing-${pair}`}
      data-trail={step}
      key={step}
      style={style}
    >
      <svg
        className={side === "left" ? "-scale-x-100" : undefined}
        preserveAspectRatio="none"
        viewBox={`0 ${shape.top} ${shape.width} ${shape.height}`}
      >
        <path className="craft-membrane" d={shape.membrane} />
        {step === 0 && (
          <>
            <path className="craft-veins" d={shape.veins} />
            <path className="craft-cell" d={shape.cell} />
            <path className="craft-spar" d={shape.spar} />
            {lights && pair === "fore" && (
              <circle
                className={`craft-light craft-light-${side}`}
                cx={shape.light[0]}
                cy={shape.light[1]}
                r="2.2"
              />
            )}
          </>
        )}
      </svg>
    </div>
  ));
};

const PAIRS: readonly Pair[] = ["hind", "fore"];
const SIDES: readonly Side[] = ["left", "right"];

/** The craft in flight. Size it with `width`; the parent sets the perspective. */
export const Craft = ({
  className,
  lights = true,
}: {
  readonly className?: string;
  readonly lights?: boolean;
}) => {
  const gradient = useId();
  return (
    <div aria-hidden="true" className={`craft ${className ?? ""}`}>
      <div className="craft-frame" data-craft-frame>
        {PAIRS.flatMap((pair) =>
          SIDES.map((side) => (
            <Wing
              key={`${pair}-${side}`}
              lights={lights}
              pair={pair}
              side={side}
            />
          ))
        )}
        <svg className="craft-pod" viewBox="0 0 128 128">
          <defs>
            <linearGradient id={gradient} x1="0" x2="1" y1="0" y2="0">
              <stop
                offset="0"
                style={{ stopColor: "var(--craft-pod-shade)" }}
              />
              <stop offset="0.55" style={{ stopColor: "var(--craft-pod)" }} />
              <stop offset="1" style={{ stopColor: "var(--craft-pod-lit)" }} />
            </linearGradient>
          </defs>
          <path d={POD} fill={`url(#${gradient})`} />
          <path className="craft-keel" d="M64 36V110" />
          <path className="craft-canopy" d={CANOPY} />
          <path className="craft-glint" d="M61.5 27.4 66.6 25.5" />
          {lights && (
            <circle className="craft-beacon" cx="64" cy="104" r="2.4" />
          )}
        </svg>
      </div>
    </div>
  );
};

/** The craft's shadow on the sand: the same plan, flattened, its wings shortening and lengthening as they beat. */
export const CraftShadow = ({ className }: { readonly className?: string }) => (
  <svg
    aria-hidden="true"
    className={`craft-shadow ${className ?? ""}`}
    viewBox="0 0 128 128"
  >
    <path d={POD} />
    <g className="shadow-wing shadow-wing-fore shadow-wing-right">
      <path d="M72 44 116 27 120 30V39L72 58Z" />
    </g>
    <g className="shadow-wing shadow-wing-fore shadow-wing-left">
      <path d="M56 44 12 27 8 30V39L56 58Z" />
    </g>
    <g className="shadow-wing shadow-wing-hind shadow-wing-right">
      <path d="M72 66 120 72 114 84 72 80Z" />
    </g>
    <g className="shadow-wing shadow-wing-hind shadow-wing-left">
      <path d="M56 66 8 72 14 84 56 80Z" />
    </g>
  </svg>
);

// Where one stage of the page meets the next: a dune ridge in the next stage's color rising over the last one,
// or a band of contour lines. Static SVG from the same generator as the hero.
import { ridge } from "@/lib/terrain";

const WIDTH = 1600;
const HEIGHT = 90;

export const RidgeEdge = ({
  seed,
  contours = false,
}: {
  readonly seed: number;
  readonly contours?: boolean;
}) => {
  const shape = ridge({
    amplitude: 44,
    base: 70,
    floor: HEIGHT + 1,
    from: 0,
    seed,
    to: WIDTH,
    vanish: [WIDTH / 2, -400],
    wavelength: [420, 760],
  });
  return (
    <svg
      aria-hidden="true"
      className={`ridge-edge ${contours ? "ridge-edge-contours" : ""}`}
      preserveAspectRatio="none"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
    >
      <path className="ridge-edge-body" d={shape.body} />
      {contours ? (
        [10, 22, 34].map((offset) => (
          <path
            className="ridge-edge-line"
            d={shape.crest}
            key={offset}
            transform={`translate(0 ${offset})`}
          />
        ))
      ) : (
        <path className="ridge-edge-shade" d={shape.shade} />
      )}
    </svg>
  );
};

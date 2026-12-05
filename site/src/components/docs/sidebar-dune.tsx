// The foot of the docs sidebar: two dune silhouettes from the hero's generator, behind the theme switch. At this
// size the slip-face shading reads as seams, so the near ridge gets only a lit crest line.
import { ridge } from "@/lib/terrain";

const WIDTH = 320;
const HEIGHT = 104;

const shape = (seed: number, base: number, amplitude: number) =>
  ridge({
    amplitude,
    base,
    floor: HEIGHT + 1,
    from: -40,
    seed,
    to: WIDTH + 40,
    vanish: [WIDTH * 0.6, -160],
    wavelength: [110, 190],
  });

export const SidebarDune = () => {
  const far = shape(211, 52, 18);
  const near = shape(223, 82, 24);
  return (
    <svg
      aria-hidden="true"
      className="sidebar-dune"
      preserveAspectRatio="xMidYMax slice"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
    >
      <path className="sidebar-dune-far" d={far.body} />
      <path className="sidebar-dune-near" d={near.body} />
      <path className="sidebar-dune-crest" d={near.crest} />
    </svg>
  );
};

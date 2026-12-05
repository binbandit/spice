// The end of the sortie: the same desert later in the day, and the craft settling onto a ridge. The descent
// plays once, when the stage first comes into view (`Live` marks it seen); the wings slow and stop.
import { Craft, CraftShadow } from "@/components/scene/craft";
import { ridge } from "@/lib/terrain";

const VIEW = { height: 420, width: 1800, x: -100 } as const;

const LAYERS = [
  { amplitude: 26, base: 150, seed: 101, wavelength: [240, 420] },
  { amplitude: 52, base: 220, seed: 113, wavelength: [380, 640] },
  { amplitude: 80, base: 320, seed: 127, wavelength: [560, 900] },
] as const;

const ridges = LAYERS.map((layer) =>
  ridge({
    amplitude: layer.amplitude,
    base: layer.base,
    floor: VIEW.height + 2,
    from: VIEW.x,
    seed: layer.seed,
    to: VIEW.x + VIEW.width,
    vanish: [VIEW.x + VIEW.width / 2, -300],
    wavelength: layer.wavelength,
  })
);

export const LandingScene = () => (
  <div aria-hidden="true" className="landing-scene">
    <div className="landing-sun" />
    {ridges.map((layer, index) => (
      <svg
        className={`landing-dune landing-dune-${index + 1}`}
        key={LAYERS[index]?.seed}
        preserveAspectRatio="xMidYMax slice"
        viewBox={`${VIEW.x} 0 ${VIEW.width} ${VIEW.height}`}
      >
        <path className="dune-body" d={layer.body} />
        <path className="dune-shade" d={layer.shade} />
        <path className="dune-rim" d={layer.crest} />
      </svg>
    ))}
    <div className="landing-shadow">
      <CraftShadow />
    </div>
    <div className="landing-craft">
      <Craft />
    </div>
  </div>
);

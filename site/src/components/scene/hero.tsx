// The landing's opening: a low pass over the dunes at golden hour (or under the moon, in dark mode). The sky,
// sun, stars and every ridge are static SVG generated at build time; `FlightControl` is the only script, and it
// moves what is already drawn.
import Link from "next/link";
import type { ReactNode } from "react";

import { CopyCommand } from "@/components/home/copy-command";
import { Craft, CraftShadow } from "@/components/scene/craft";
import { FlightControl } from "@/components/scene/flight";
import { githubUrl } from "@/lib/shared";
import { ridge, seeded } from "@/lib/terrain";

/** The dune band's viewBox: wide enough to overscan any screen, tall enough to hold the horizon. */
const BAND = { height: 430, top: 470, width: 2400, x: -400 } as const;

interface Layer {
  readonly seed: number;
  readonly base: number;
  readonly amplitude: number;
  readonly wavelength: readonly [number, number];
  /** 0 is the horizon, 1 is under the craft: how far it moves for scroll and pointer. */
  readonly depth: number;
  /** Phones draw fewer ridges. */
  readonly wide?: boolean;
}

const LAYERS: readonly Layer[] = [
  { amplitude: 18, base: 566, depth: 0.04, seed: 11, wavelength: [200, 360] },
  {
    amplitude: 30,
    base: 598,
    depth: 0.14,
    seed: 23,
    wavelength: [280, 460],
    wide: true,
  },
  { amplitude: 50, base: 642, depth: 0.3, seed: 31, wavelength: [360, 600] },
  {
    amplitude: 70,
    base: 706,
    depth: 0.5,
    seed: 43,
    wavelength: [480, 760],
    wide: true,
  },
  { amplitude: 96, base: 790, depth: 0.74, seed: 59, wavelength: [620, 960] },
  { amplitude: 64, base: 884, depth: 1, seed: 73, wavelength: [760, 1100] },
];

/** Ahead of the craft and high above the horizon, so the lines fan out without flattening. */
const VANISH = [BAND.x + BAND.width / 2, 150] as const;

const ridges = LAYERS.map((layer) =>
  ridge({
    amplitude: layer.amplitude,
    base: layer.base,
    floor: BAND.top + BAND.height + 2,
    from: BAND.x,
    seed: layer.seed,
    to: BAND.x + BAND.width,
    vanish: VANISH,
    wavelength: layer.wavelength,
  })
);

/** Stars for the night sky: positions in percent, so they hold on any screen. */
const hundredths = (value: number) => Math.round(value * 100) / 100;

const stars = (() => {
  const random = seeded(7);
  return Array.from({ length: 150 }, (_, index) => ({
    r: hundredths(random() < 0.08 ? 1.5 : 0.6 + random() * 0.7),
    twinkle: index % 11 === 0,
    x: hundredths(random() * 100),
    // Fewer stars low in the sky, where the haze is.
    y: hundredths(random() ** 1.6 * 62),
  }));
})();

const Hud = ({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className: string;
}) => <div className={`hud-readout ${className}`}>{children}</div>;

/** The compass tape: 10° ticks over a full turn twice, so it can slide either way. */
const Compass = () => (
  <div aria-hidden="true" className="hud-compass">
    <div className="hud-compass-tape" data-hud-tape>
      {Array.from({ length: 72 }, (_, index) => {
        const degrees = (index * 10) % 360;
        const label =
          ({ 0: "N", 90: "E", 180: "S", 270: "W" } as Record<number, string>)[
            degrees
          ] ?? (degrees % 30 === 0 ? String(degrees).padStart(3, "0") : "");
        return (
          <span
            className="hud-compass-tick"
            data-major={label !== ""}
            key={index}
          >
            {label}
          </span>
        );
      })}
    </div>
    <span className="hud-compass-caret" />
  </div>
);

export const Hero = ({
  command,
  crates,
  packages,
  pitch,
  title,
  version,
}: {
  readonly command: string;
  readonly crates: number;
  readonly packages: number;
  readonly pitch: string;
  readonly title: string;
  readonly version: string;
}) => (
  <section aria-labelledby="hero-title" className="hero" data-hero>
    <div aria-hidden="true" className="hero-sky" data-depth="0" />
    {/* Stars sit in a still frame masked around the words (scene.css), and drift inside it. */}
    <div aria-hidden="true" className="hero-night">
      <svg className="hero-stars" data-depth="0.02">
        {stars.map((star) => (
          <circle
            className={star.twinkle ? "hero-star-twinkle" : undefined}
            cx={`${star.x}%`}
            cy={`${star.y}%`}
            key={`${star.x}-${star.y}`}
            r={star.r}
          />
        ))}
      </svg>
    </div>
    <div aria-hidden="true" className="hero-orb" data-depth="0.02">
      <svg className="hero-sun" viewBox="-260 -260 520 520">
        <defs>
          <radialGradient id="sun-glow">
            <stop
              offset="0.3"
              style={{ stopColor: "var(--sun-glow)", stopOpacity: 0.95 }}
            />
            <stop
              offset="1"
              style={{ stopColor: "var(--sun-glow)", stopOpacity: 0 }}
            />
          </radialGradient>
          <clipPath id="sun-low">
            <rect height="200" width="400" x="-200" y="18" />
          </clipPath>
          <radialGradient cx="0.4" cy="0.38" id="moon-face" r="0.7">
            <stop offset="0" style={{ stopColor: "#f8f4ea" }} />
            <stop offset="1" style={{ stopColor: "#d9d4e6" }} />
          </radialGradient>
          {/* Heat rising off the sand: a slow turbulence warping the disc and the horizon under it. */}
          <filter height="1.4" id="heat" width="1.4" x="-0.2" y="-0.2">
            <feTurbulence
              baseFrequency="0.004 0.035"
              numOctaves="1"
              result="noise"
              seed="4"
              type="fractalNoise"
            >
              <animate
                attributeName="baseFrequency"
                dur="9s"
                repeatCount="indefinite"
                values="0.004 0.035;0.005 0.044;0.004 0.035"
              />
            </feTurbulence>
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="12" />
          </filter>
        </defs>
        <circle fill="url(#sun-glow)" r="260" />
        <circle className="hero-sun-disc" r="128" />
        {/* The shimmer only near the horizon, where the hot air is: a warped copy of the lower disc. */}
        <g clipPath="url(#sun-low)">
          <circle className="hero-sun-disc" filter="url(#heat)" r="128" />
        </g>
        <g className="hero-moon">
          <circle fill="url(#moon-face)" r="112" />
          {/* A few faint seas, off-centre and uneven, so the face reads as a moon and not a pattern. */}
          <ellipse
            cx="-30"
            cy="-34"
            rx="34"
            ry="20"
            transform="rotate(-24 -30 -34)"
          />
          <ellipse
            cx="14"
            cy="-20"
            rx="22"
            ry="15"
            transform="rotate(18 14 -20)"
          />
          <ellipse cx="-44" cy="12" rx="16" ry="24" />
          <ellipse cx="26" cy="30" rx="12" ry="9" />
        </g>
      </svg>
    </div>
    <div className="hero-band">
      {ridges.map((layer, index) => {
        const config = LAYERS[index];
        return (
          <svg
            aria-hidden="true"
            className={`hero-dune hero-dune-${index + 1} ${config?.wide ? "hero-dune-wide" : ""}`}
            data-depth={config?.depth}
            key={config?.seed}
            preserveAspectRatio="xMidYMax slice"
            viewBox={`${BAND.x} ${BAND.top} ${BAND.width} ${BAND.height}`}
          >
            <path className="dune-body" d={layer.body} />
            <path className="dune-shade" d={layer.shade} />
            <path className="dune-rim" d={layer.crest} />
          </svg>
        );
      })}
    </div>
    <div className="hero-craft-shadow" data-craft-shadow>
      <CraftShadow />
    </div>
    <canvas aria-hidden="true" className="hero-sand" data-sand />
    <div className="hero-craft" data-craft>
      <Craft />
    </div>

    <div aria-hidden="true" className="hud">
      <span className="hud-corner hud-corner-tl" />
      <span className="hud-corner hud-corner-tr" />
      <span className="hud-corner hud-corner-bl" />
      <span className="hud-corner hud-corner-br" />
      <Compass />
      <Hud className="hud-tl">
        HDG <b data-hud="heading">270°</b>
      </Hud>
      <Hud className="hud-tr">
        ALT <b data-hud="altitude">0040</b> FT
      </Hud>
      <Hud className="hud-bl">
        WIND <b data-hud="wind">010° 14</b> KT
      </Hud>
      <Hud className="hud-br">
        SORTIE <b data-hud="sortie">00</b>%
      </Hud>
      <Hud className="hud-side hud-side-l">ORNI {version}</Hud>
      <Hud className="hud-side hud-side-r">
        {packages} PACKAGES {crates} CRATES
      </Hud>
    </div>

    <div className="hero-copy">
      <h1 className="hero-title" id="hero-title">
        {title}
      </h1>
      <p className="hero-pitch">{pitch}</p>
      <div className="hero-actions">
        <CopyCommand command={command} tone="hud" />
        <Link className="hero-link hero-link-primary" href="/docs">
          Read the docs
        </Link>
        <a className="hero-link" href={githubUrl}>
          GitHub
        </a>
      </div>
    </div>
    <FlightControl />
  </section>
);

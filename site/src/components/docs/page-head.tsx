// The top of a docs page: the title over a band of contour lines, and a HUD line saying where the page sits in
// the sidebar's reading order. The contours are seeded by the page's URL, so every page has its own patch of
// ground and keeps it from build to build.
import { DocsTitle } from "fumadocs-ui/layouts/docs/page";

import { contours } from "@/lib/terrain";

const WIDTH = 1200;
const HEIGHT = 300;

/** A stable number from a string, for seeding. */
const seedOf = (text: string) => {
  let hash = 17;
  for (const char of text) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 2_147_483_647;
  }
  return hash;
};

const pad = (value: number) => String(value).padStart(2, "0");

export const PageHead = ({
  place,
  title,
  url,
}: {
  readonly place: {
    readonly section: string;
    readonly index: number;
    readonly total: number;
  };
  readonly title: string;
  readonly url: string;
}) => {
  const lines = contours({
    cell: 15,
    height: HEIGHT,
    levels: 10,
    scale: 360,
    seed: seedOf(url),
    width: WIDTH,
  });
  return (
    <header className="docs-head">
      <svg
        aria-hidden="true"
        className="docs-band"
        preserveAspectRatio="xMinYMid slice"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      >
        <path
          d={lines.flatMap((line) => (line.index ? [] : [line.d])).join("")}
        />
        <path
          className="docs-band-index"
          d={lines.flatMap((line) => (line.index ? [line.d] : [])).join("")}
        />
      </svg>
      <p className="hud-label docs-head-hud">
        <span>{place.section}</span>
        <span>
          Page {pad(place.index)} of {pad(place.total)}
        </span>
      </p>
      <DocsTitle className="docs-title">{title}</DocsTitle>
    </header>
  );
};

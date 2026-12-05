import type { SVGProps } from "react";

// The cinnamon scroll (assets/logo/spice-mark-mono.svg): a cinnamon quill seen end-on, one stroke that reads as an
// S. The view box hugs the ink, so the mark sits beside text like a letter. Three grains of spice wait, hidden, on
// the lower curl's outer edge; hovering whatever holds the mark sheds them one after another (docs.css).
const SCROLL =
  "M63 43.8A12.9 12.9 0 0 0 63 18A22 22 0 0 0 63 62A24 24 0 0 1 63 110A14.1 14.1 0 0 1 63 81.8";
const GRAINS = [
  { d: "M95 70.5L102 77.5L95 84.5L88 77.5Z", delay: "0s" },
  { d: "M95 88.5L101 94.5L95 100.5L89 94.5Z", delay: "0.45s" },
  { d: "M88 102L93 107L88 112L83 107Z", delay: "0.9s" },
] as const;

/** The scroll mark, in the surrounding text color. Size it by height (`h-5 w-auto`). */
export const SpiceMark = (props: SVGProps<SVGSVGElement>) => (
  <svg
    aria-hidden="true"
    fill="currentColor"
    overflow="visible"
    viewBox="31 8 66 112"
    {...props}
  >
    <path d={SCROLL} fill="none" stroke="currentColor" strokeWidth={13} />
    {GRAINS.map(({ d, delay }) => (
      <path
        className="spice-mark-grain"
        d={d}
        key={d}
        style={{ animationDelay: delay }}
      />
    ))}
  </svg>
);

// The wordmark's strokes: x-height 22 to 80 (the round letters reach the same lines), the p's descender to 106.
const WORDMARK =
  "M37.01 33.37A17 12 0 1 0 22 51A17 12 0 1 1 6.99 68.63M62 24V106M110 51A24 24 0 0 1 62 51A24 24 0 0 1 110 51M133 24V80M197.84 34.94A24 24 0 1 0 197.84 67.06M223 51H275.57M271 51A24 24 0 1 0 265.39 66.43";
const TITTLE = "M133 0L140 7L133 14L126 7Z";
const TITTLE_CORE = "M133 3.8L136.2 7L133 10.2L129.8 7Z";

/**
 * The lowercase wordmark from the lockups, drawn as strokes (no font). The i's tittle is a grain of spice, blue
 * within blue (docs.css). Size it by height; beside a `SpiceMark` 0.9 times as tall, it matches the lockups.
 */
export const SpiceWordmark = (props: SVGProps<SVGSVGElement>) => (
  <svg aria-hidden="true" viewBox="0 0 276 106" {...props}>
    <path d={WORDMARK} fill="none" stroke="currentColor" strokeWidth={10} />
    <path className="spice-wordmark-tittle" d={TITTLE} />
    <path className="spice-wordmark-tittle-core" d={TITTLE_CORE} />
  </svg>
);

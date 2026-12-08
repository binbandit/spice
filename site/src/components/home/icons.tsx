// The landing's line icons, 13px on a 24px grid.
import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

const Line = ({ children, strokeWidth = 2, ...props }: IconProps) => (
  <svg
    aria-hidden="true"
    fill="none"
    height="13"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth={strokeWidth}
    viewBox="0 0 24 24"
    width="13"
    {...props}
  >
    {children}
  </svg>
);

export const CopyIcon = (props: IconProps) => (
  <Line strokeWidth={1.75} {...props}>
    <rect height="13" rx="2" width="13" x="9" y="9" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </Line>
);

export const CheckIcon = (props: IconProps) => (
  <Line strokeWidth={2} {...props}>
    <path d="M20 6L9 17l-5-5" />
  </Line>
);

export const SearchIcon = (props: IconProps) => (
  <Line {...props}>
    <circle cx="11" cy="11" r="7" />
    <line x1="20" x2="16.2" y1="20" y2="16.2" />
  </Line>
);

export const SunIcon = (props: IconProps) => (
  <Line {...props}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2.5M12 19.5V22M4.93 4.93l1.77 1.77M17.3 17.3l1.77 1.77M2 12h2.5M19.5 12H22M4.93 19.07l1.77-1.77M17.3 6.7l1.77-1.77" />
  </Line>
);

export const MoonIcon = (props: IconProps) => (
  <Line {...props}>
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </Line>
);

export const GitHubIcon = () => (
  <Line>
    <path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" />
  </Line>
);

/** The grain: the one ornament, a small blue diamond before each section number. */
export const Diamond = () => (
  <svg
    aria-hidden="true"
    fill="none"
    height="10"
    viewBox="0 0 10 10"
    width="10"
  >
    <polygon fill="var(--brand-blue)" points="5,0.8 9.2,5 5,9.2 0.8,5" />
  </svg>
);

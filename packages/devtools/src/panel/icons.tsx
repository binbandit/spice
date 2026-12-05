// Small stroke icons drawn on a 16px grid.
import type { ReactNode } from "react";

const Icon = ({ children }: { readonly children: ReactNode }) => (
  <svg
    aria-hidden="true"
    className="sd-icon"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="1.5"
    viewBox="0 0 16 16"
  >
    {children}
  </svg>
);

export const PauseIcon = () => (
  <Icon>
    <path d="M5.5 3.5v9M10.5 3.5v9" />
  </Icon>
);

export const PlayIcon = () => (
  <Icon>
    <path d="M5 3.5v9l7-4.5z" />
  </Icon>
);

export const RefreshIcon = () => (
  <Icon>
    <path d="M12.5 8a4.5 4.5 0 1 1-1.32-3.18M12.5 3v2.5H10" />
  </Icon>
);

export const CloseIcon = () => (
  <Icon>
    <path d="M4 4l8 8M12 4l-8 8" />
  </Icon>
);

export const GaugeIcon = () => (
  <Icon>
    <path d="M3 11.5a5 5 0 1 1 10 0M8 11.5l2.5-3.5" />
  </Icon>
);

export const ChevronIcon = () => (
  <svg
    aria-hidden="true"
    fill="none"
    height="10"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="1.5"
    viewBox="0 0 10 10"
    width="10"
  >
    <path d="M3.5 2l3 3-3 3" />
  </svg>
);

import type { SVGProps } from "react";

/** The Keel Pod mark (assets/logo/orni-mark-mono.svg), in the surrounding text color. */
export const OrniMark = (props: SVGProps<SVGSVGElement>) => (
  <svg aria-hidden="true" fill="currentColor" viewBox="0 0 128 128" {...props}>
    <path
      d="M64 12C70 12 73 22 73 32 73 37 72 41 72 44L116 27 120 30V39L72 58V66L120 72 114 84 71 80 64 116 57 80 14 84 8 72 56 66V58L8 39V30L12 27 56 44C56 41 55 37 55 32 55 22 58 12 64 12ZM60 26 68 23V30L60 33Z"
      fillRule="evenodd"
    />
  </svg>
);

/** The lowercase wordmark from the lockups, drawn as paths (no font). */
export const OrniWordmark = (props: SVGProps<SVGSVGElement>) => (
  <svg aria-hidden="true" fill="currentColor" viewBox="0 0 216 80" {...props}>
    <path
      d="M29 22C11.6 22 0 34 0 51S11.6 80 29 80 58 68 58 51 46.4 22 29 22ZM29 32C40.5 32 48 40 48 51S40.5 70 29 70 10 62 10 51 17.5 32 29 32ZM74 80V24H84V34C90 26 99 22 110 22H116V32H110C94 32 84 42 84 57V80ZM128 80V24H138V33C143 26 151 22 160 22 176 22 186 33 186 51V80H176V52C176 39 170 32 159 32S138 41 138 53V80ZM204 24H214V80H204ZM209 0 216 7 209 14 202 7Z"
      fillRule="evenodd"
    />
  </svg>
);

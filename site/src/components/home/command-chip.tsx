import type { CSSProperties } from "react";

import { CopyButton } from "@/components/home/copy-button";
import { CheckIcon, CopyIcon } from "@/components/home/icons";

/** A shell command as a chip; the whole chip copies it. */
export const CommandChip = ({
  className,
  command,
  style,
}: {
  readonly className?: string;
  readonly command: string;
  readonly style?: CSSProperties;
}) => (
  <CopyButton
    className={className === undefined ? "cmd-chip" : `cmd-chip ${className}`}
    label={`Copy ${command}`}
    style={style}
    text={command}
  >
    <span>{command}</span>
    <span aria-hidden="true" className="copy-btn">
      <CopyIcon className="copy-icon-default" />
      <CheckIcon className="copy-icon-check" />
    </span>
  </CopyButton>
);

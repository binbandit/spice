"use client";
import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

/** How long the pressed look holds after a copy. */
const FLASH_MS = 220;

/** A button that copies `text`, dips for a moment, and tells screen readers it copied. */
export const CopyButton = ({
  children,
  className,
  label,
  style,
  text,
}: {
  readonly children: ReactNode;
  readonly className: string;
  readonly label: string;
  readonly style?: CSSProperties;
  readonly text: string;
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    setCopied(true);
    await navigator.clipboard.writeText(text);
  };

  return (
    <button
      aria-label={label}
      className={copied ? `${className} copied` : className}
      onClick={copy}
      style={style}
      type="button"
    >
      {children}
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </button>
  );
};

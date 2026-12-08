"use client";
import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

/** How long the copied checkmark holds after a copy. */
const FLASH_MS = 1400;

/** A button that copies `text`, swaps to a checkmark briefly, and tells screen readers it copied. */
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
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Clipboard access can be unavailable in restricted contexts.
    }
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

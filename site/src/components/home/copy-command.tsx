"use client";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

const tones = {
  /** On the page: a sand field. */
  field:
    "border-fd-border bg-fd-card text-fd-foreground h-12 max-w-md rounded-[10px] border",
  /** Over the hero sky: a glassy instrument readout. */
  hud: "copy-hud h-12 max-w-[26rem] rounded-[3px] border",
} as const;

/** A shell command with a copy button that says when it copied. */
export const CopyCommand = ({
  command,
  tone = "field",
}: {
  readonly command: string;
  readonly tone?: keyof typeof tones;
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    await navigator.clipboard.writeText(command);
    setCopied(true);
  };

  return (
    <div
      className={`flex w-full items-center gap-3 pr-1.5 pl-4 font-mono text-[13px] ${tones[tone]}`}
    >
      <span aria-hidden="true" className="opacity-55 select-none">
        $
      </span>
      <code className="min-w-0 flex-1 truncate">{command}</code>
      <button
        aria-label={copied ? "Copied" : `Copy "${command}"`}
        className="copy-button grid size-9 place-items-center rounded-[3px] transition-colors"
        onClick={copy}
        type="button"
      >
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      </button>
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied to the clipboard" : ""}
      </span>
    </div>
  );
};

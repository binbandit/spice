"use client";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

/** A shell command with a copy button that says when it copied. */
export const CopyCommand = ({ command }: { readonly command: string }) => {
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
    <div className="border-fd-border bg-fd-card flex h-12 w-full max-w-md items-center gap-3 rounded-[10px] border pr-1.5 pl-4 font-mono text-[14px]">
      <span aria-hidden="true" className="text-fd-muted-foreground select-none">
        $
      </span>
      <code className="text-fd-foreground min-w-0 flex-1 truncate">
        {command}
      </code>
      <button
        aria-label={copied ? "Copied" : `Copy "${command}"`}
        className="text-fd-muted-foreground hover:bg-fd-accent hover:text-fd-foreground grid size-9 place-items-center rounded-md transition-colors"
        onClick={copy}
        type="button"
      >
        {copied ? (
          <Check className="text-patina size-4" />
        ) : (
          <Copy className="size-4" />
        )}
      </button>
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied to the clipboard" : ""}
      </span>
    </div>
  );
};

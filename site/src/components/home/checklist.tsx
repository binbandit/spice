"use client";
// The README's four commands as a pre-flight checklist: challenge on the left, response on the right. Running
// down it is the point, so each item copies its command and ticks itself off.
import { Check } from "lucide-react";
import { useEffect, useState } from "react";

/** The checklist response for a command, in the card's own vocabulary. */
const responseOf = (command: string) => {
  if (command.includes(" create ")) {
    return "Scaffold";
  }
  if (command.startsWith("cd ")) {
    return "Enter";
  }
  if (command.endsWith(" install")) {
    return "Install";
  }
  return command.includes(" dev") ? "Run" : "Check";
};

export const Checklist = ({
  commands,
}: {
  readonly commands: readonly string[];
}) => {
  const [checked, setChecked] = useState<ReadonlySet<number>>(new Set());
  const [copied, setCopied] = useState<number | null>(null);

  useEffect(() => {
    if (copied === null) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(null), 1400);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const run = async (index: number, command: string) => {
    await navigator.clipboard.writeText(command);
    setCopied(index);
    setChecked((previous) => new Set(previous).add(index));
  };

  return (
    <div className="checklist">
      <div className="checklist-head hud-label">
        <span>Pre-flight</span>
        <span>
          {checked.size}/{commands.length}
        </span>
      </div>
      <ol className="checklist-items">
        {commands.map((command, index) => (
          <li key={command}>
            <button
              aria-label={`Copy "${command}"`}
              className="checklist-item"
              data-checked={checked.has(index)}
              onClick={() => run(index, command)}
              type="button"
            >
              <span aria-hidden="true" className="checklist-box">
                {checked.has(index) ? <Check className="size-3.5" /> : null}
              </span>
              <code className="checklist-command">{command}</code>
              <span aria-hidden="true" className="checklist-leader" />
              <span className="checklist-response hud-label">
                {copied === index ? "Copied" : responseOf(command)}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <span aria-live="polite" className="sr-only">
        {copied === null ? "" : "Copied to the clipboard"}
      </span>
    </div>
  );
};

// A coding agent asking a running app about its stores. The commands are the CLI's real ones, and so are the
// output shapes: `stores` prints pretty JSON, `watch` streams one JSON event per line (packages/devtools).
import { Fragment } from "react";

import { Reveal } from "@/components/home/reveal";

const TRANSCRIPT = [
  {
    command: `spice-devtools stores "notes*"`,
    output: `[
  {
    "name": "notes.list",
    "family": "resource",
    "version": 3,
    "lastCommit": "transition",
    "status": "ready",
    "subscribers": 1
  }
]`,
  },
  {
    command: `spice-devtools watch "notes*"`,
    output: `{"event":"store-commits","page":"page-1","commits":[{"name":"notes.list","version":4,"kind":"transition"}]}`,
  },
] as const;

/** A field of JSON and the comma that ends it. */
const FIELD = /[^,]+,?/gu;

/** Lets a one-line JSON event wrap between its fields instead of mid-word. */
const wrapBetweenFields = (output: string) =>
  Array.from(output.matchAll(FIELD), ({ 0: field, index }) => (
    <Fragment key={index}>
      {field}
      <wbr />
    </Fragment>
  ));

export const Terminal = () => (
  <Reveal className="terminal-panel">
    {TRANSCRIPT.map((entry, index) => (
      <div className="term-block" key={entry.command}>
        <div className="term-cmd">
          <span aria-hidden="true" className="term-prompt">
            $
          </span>
          <span>{entry.command}</span>
        </div>
        <div
          className="term-out"
          style={{ transitionDelay: `${200 + index * 250}ms` }}
        >
          {wrapBetweenFields(entry.output)}
        </div>
      </div>
    ))}
  </Reveal>
);

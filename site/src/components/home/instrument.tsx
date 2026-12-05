"use client";
// One Orni resource store on a cockpit instrument. Nothing loads until a component reads it; the first read is a
// `default` commit (a sharp spike on the trace), settled data and server pushes are `transition` commits (smooth
// waves); pushes only arrive while something watches, and the watch stops when the last reader leaves.
import { useEffect, useReducer, useRef } from "react";

type Kind = "default" | "transition" | "note";

interface Entry {
  readonly id: number;
  readonly kind: Kind;
  readonly version: number | null;
  readonly text: string;
  /** When it happened, on the page clock: where it sits on the trace. */
  readonly at: number;
}

interface State {
  readonly mounted: boolean;
  readonly status: "idle" | "loading" | "ready";
  readonly notes: readonly string[];
  readonly version: number;
  readonly log: readonly Entry[];
  readonly nextId: number;
}

type Action =
  | { readonly type: "mount"; readonly at: number }
  | { readonly type: "settle"; readonly at: number }
  | { readonly type: "push"; readonly at: number }
  | { readonly type: "unmount"; readonly at: number };

const SEED = ["Groceries", "Ideas for the offsite"];
const PUSHED = [
  "Release checklist",
  "Reply to Sam",
  "Book the venue",
  "Read the RFC",
];

const log = (state: State, kind: Kind, text: string, at: number): State => {
  const version = kind === "note" ? state.version : state.version + 1;
  const entry = {
    at,
    id: state.nextId,
    kind,
    text,
    version: kind === "note" ? null : version,
  };
  return {
    ...state,
    log: [entry, ...state.log].slice(0, 12),
    nextId: state.nextId + 1,
    version,
  };
};

const reduce = (state: State, action: Action): State => {
  switch (action.type) {
    case "mount": {
      if (state.mounted) {
        return state;
      }
      const observed = { ...state, mounted: true };
      return state.status === "idle"
        ? log(
            { ...observed, status: "loading" },
            "default",
            "loading: first reader mounted",
            action.at
          )
        : log(observed, "note", "observed again: watch restarted", action.at);
    }
    case "settle": {
      return state.status === "loading"
        ? log(
            { ...state, notes: SEED, status: "ready" },
            "transition",
            `settled: ${SEED.length} notes`,
            action.at
          )
        : state;
    }
    case "push": {
      if (!state.mounted || state.status !== "ready") {
        return state;
      }
      const title =
        PUSHED[(state.notes.length - SEED.length) % PUSHED.length] ??
        "Untitled";
      return log(
        { ...state, notes: [...state.notes, title] },
        "transition",
        `pushed: "${title}"`,
        action.at
      );
    }
    case "unmount": {
      return state.mounted
        ? log(
            { ...state, mounted: false },
            "note",
            "unobserved: watch stopped",
            action.at
          )
        : state;
    }
    default: {
      return state;
    }
  }
};

/** What the list's `useStoreValue(notes)` gives it right now (the Take-off example's NoteList). */
const returnedBy = (state: State) => {
  if (!state.mounted) {
    return "nothing: the list isn't rendered";
  }
  return state.status === "ready"
    ? `ready, ${state.notes.length} notes`
    : "suspends on the first load";
};

const initial: State = {
  log: [],
  mounted: false,
  nextId: 0,
  notes: [],
  status: "idle",
  version: 0,
};

const LOAD_MS = 1100;
/** The page clock commits are stamped with. */
const at = () => performance.now();
/** How much time the trace shows, right edge is now. */
const WINDOW_MS = 14_000;

/** The trace's height at `dx` pixels from a commit: a spike for default, a wavelet for transition. */
const pulse = (kind: Kind, dx: number) => {
  if (kind === "default") {
    // A hard, narrow spike: up in 4px, down past the line in 3px, a small undershoot that recovers in 7px.
    if (dx < -4 || dx > 10) {
      return 0;
    }
    if (dx <= 0) {
      return (dx + 4) / 4;
    }
    return dx <= 3 ? 1 - (dx / 3) * 1.25 : -0.25 + ((dx - 3) / 7) * 0.25;
  }
  if (kind === "transition") {
    const envelope = Math.exp(-((dx / 26) ** 2));
    return 0.52 * envelope * Math.cos(dx / 9);
  }
  return 0;
};

/** Canvas text needs the real family name next/font gave Martian Mono, not the CSS variable. */
let mono = "";

const drawTrace = (
  canvas: HTMLCanvasElement,
  entries: readonly Entry[],
  now: number
) => {
  const context = canvas.getContext("2d");
  if (mono === "") {
    mono =
      getComputedStyle(canvas).getPropertyValue("--font-martian").trim() ||
      "monospace";
  }
  if (context === null) {
    return;
  }
  const ratio = Math.min(window.devicePixelRatio, 2);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  const base = height * 0.66;
  const amplitude = height * 0.5;
  const xOf = (time: number) =>
    width - 18 - ((now - time) / WINDOW_MS) * (width - 18);
  const visible = entries.filter((entry) => xOf(entry.at) > -60);

  // Watch markers: dashed verticals where a reader arrived again or left.
  context.setLineDash([2, 4]);
  context.lineWidth = 1;
  context.strokeStyle = "rgb(255 176 72 / 0.35)";
  for (const entry of visible) {
    if (entry.kind === "note") {
      const x = xOf(entry.at);
      context.beginPath();
      context.moveTo(x, 14);
      context.lineTo(x, height - 10);
      context.stroke();
    }
  }
  context.setLineDash([]);

  const points: [number, number][] = [];
  for (let x = 0; x <= width - 18; x += 1.5) {
    let y = 0;
    for (const entry of visible) {
      y += pulse(entry.kind, x - xOf(entry.at));
    }
    // A little phosphor noise on the line, drifting with time.
    const hiss =
      0.012 *
      Math.sin(x * 0.8 + now * 0.004) *
      Math.sin(x * 0.13 - now * 0.0013);
    points.push([x, base - (y + hiss) * amplitude]);
  }
  const stroke = (width_: number, style: string, blur: number) => {
    context.lineWidth = width_;
    context.strokeStyle = style;
    context.shadowBlur = blur;
    context.shadowColor = "rgb(255 160 40 / 0.9)";
    context.beginPath();
    for (const [index, [x, y]] of points.entries()) {
      if (index === 0) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    }
    context.stroke();
  };
  context.lineJoin = "round";
  stroke(4, "rgb(255 150 40 / 0.22)", 14);
  stroke(1.4, "rgb(255 214 150 / 0.95)", 6);
  context.shadowBlur = 0;
  const head = points.at(-1);
  if (head !== undefined) {
    context.fillStyle = "rgb(255 230 180)";
    context.beginPath();
    context.arc(head[0], head[1], 2.6, 0, Math.PI * 2);
    context.fill();
  }

  // Labels ride with their commits.
  context.font = `500 9.5px ${mono}`;
  context.textAlign = "center";
  for (const entry of visible) {
    if (entry.kind !== "note") {
      const x = xOf(entry.at);
      context.fillStyle = "rgb(255 196 120 / 0.85)";
      const top =
        entry.kind === "default"
          ? base - amplitude - 10
          : base - amplitude * 0.62 - 10;
      const label = `v${entry.version}`;
      const half = context.measureText(label).width / 2 + 4;
      context.fillText(
        label,
        Math.min(width - half, Math.max(half, x)),
        Math.max(12, top)
      );
    }
  }
};

const Glyph = ({ kind }: { readonly kind: "default" | "transition" }) => (
  <svg aria-hidden="true" className="instrument-glyph" viewBox="0 0 28 14">
    <path
      d={
        kind === "default"
          ? "M0 11H9L12 1 15 13 17 11H28"
          : "M0 9C4 9 5 3 9 3S13 13 17 13 21 7 28 9"
      }
    />
  </svg>
);

export const Instrument = () => {
  const [state, dispatch] = useReducer(reduce, initial);
  const canvas = useRef<HTMLCanvasElement>(null);
  const timers = useRef<number[]>([]);
  const entries = useRef<readonly Entry[]>([]);
  const still = useRef(false);

  const mount = () => {
    dispatch({ at: at(), type: "mount" });
    timers.current.push(
      window.setTimeout(() => dispatch({ at: at(), type: "settle" }), LOAD_MS)
    );
  };

  // The trace runs only while the instrument is on screen. The first time it comes into view it flies its own
  // short sequence: the list mounts, loads, settles, and the server pushes a note.
  useEffect(() => {
    const element = canvas.current;
    if (element === null) {
      return;
    }
    still.current = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    let frame = 0;
    let started = false;
    const queued = timers.current;
    const loop = () => {
      drawTrace(element, entries.current, at());
      frame = requestAnimationFrame(loop);
    };
    const observer = new IntersectionObserver(([entry]) => {
      const visible = entry?.isIntersecting ?? false;
      if (visible && !started) {
        started = true;
        if (still.current) {
          dispatch({ at: at() - 3000, type: "mount" });
          dispatch({ at: at() - 1800, type: "settle" });
        } else {
          queued.push(
            window.setTimeout(() => dispatch({ at: at(), type: "mount" }), 500),
            window.setTimeout(
              () => dispatch({ at: at(), type: "settle" }),
              500 + LOAD_MS
            ),
            window.setTimeout(() => dispatch({ at: at(), type: "push" }), 3400)
          );
        }
      }
      cancelAnimationFrame(frame);
      frame = 0;
      if (visible && !still.current) {
        frame = requestAnimationFrame(loop);
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      for (const timer of queued) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  // Draw on every commit too: held still, or scrolled away mid-flight, the trace still shows what happened.
  useEffect(() => {
    entries.current = state.log;
    if (canvas.current !== null) {
      drawTrace(canvas.current, state.log, at());
    }
  }, [state.log]);

  const canPush = state.mounted && state.status === "ready";
  const lastCommit = state.log.find((entry) => entry.kind !== "note");

  return (
    <figure
      aria-label="A live model of a demand-driven store"
      className="instrument"
    >
      <div className="instrument-screens">
        <div className="instrument-screen instrument-scope">
          <div className="instrument-legend hud-label">
            <span>
              Commits <b>notes.list</b>
            </span>
            <span className="instrument-key">
              <Glyph kind="default" /> default
            </span>
            <span className="instrument-key">
              <Glyph kind="transition" /> transition
            </span>
          </div>
          <canvas
            aria-hidden="true"
            className="instrument-trace"
            ref={canvas}
          />
          <ol aria-label="Commit log" className="instrument-log">
            {state.log.slice(0, 3).map((entry) => (
              <li data-kind={entry.kind} key={entry.id}>
                <span>
                  {entry.kind === "note"
                    ? "watch"
                    : `v${entry.version} ${entry.kind}`}
                </span>
                {entry.text}
              </li>
            ))}
          </ol>
        </div>
        <div className="instrument-screen instrument-view">
          <div className="instrument-legend hud-label">
            <span>
              <b>{"<NoteList />"}</b>
            </span>
            <span>{state.mounted ? "Mounted" : "Not mounted"}</span>
          </div>
          <div aria-live="polite" className="instrument-notes">
            {!state.mounted && (
              <p>Nothing on screen reads the notes, so nothing loads.</p>
            )}
            {state.mounted && state.status === "loading" && (
              <div aria-label="Loading notes" className="instrument-loading">
                <span />
                <span />
              </div>
            )}
            {state.mounted && state.status === "ready" && (
              <ul>
                {state.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
          </div>
          <dl className="instrument-hook">
            <div>
              <dt>hook</dt>
              <dd>useStoreValue(notes)</dd>
            </div>
            <div>
              <dt>returns</dt>
              <dd>{returnedBy(state)}</dd>
            </div>
          </dl>
        </div>
      </div>
      <dl className="instrument-readouts">
        <div>
          <dt className="hud-label">Status</dt>
          <dd>{state.status === "idle" ? "Not loaded" : state.status}</dd>
        </div>
        <div>
          <dt className="hud-label">Version</dt>
          <dd>v{state.version}</dd>
        </div>
        <div>
          <dt className="hud-label">Last commit</dt>
          <dd>{lastCommit?.kind ?? "None"}</dd>
        </div>
        <div>
          <dt className="hud-label">Subscribers</dt>
          <dd>{state.mounted ? 1 : 0}</dd>
        </div>
      </dl>
      <div className="instrument-controls">
        <button
          aria-checked={state.mounted}
          className="instrument-switch"
          onClick={
            state.mounted
              ? () => dispatch({ at: at(), type: "unmount" })
              : mount
          }
          role="switch"
          type="button"
        >
          <span aria-hidden="true" className="instrument-switch-track">
            <span />
          </span>
          Show the list
        </button>
        <button
          className="instrument-push"
          disabled={!canPush}
          onClick={() => dispatch({ at: at(), type: "push" })}
          type="button"
        >
          Push a note from the server
        </button>
        <p className="instrument-hint">
          {canPush
            ? "The server watch is on while the list is mounted."
            : "Pushes only arrive while something reads the store."}
        </p>
      </div>
    </figure>
  );
};

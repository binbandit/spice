"use client";
// A live model of one resource store. Nothing loads until the list mounts and reads it: that first read is a
// `default` commit (a sharp step on the trace), the settled notes and every server push are `transition` commits
// (smooth waves). Pushes only arrive while something watches the store. When the list unmounts the watch stops a
// microtask later, but the snapshot stays: mounting again shows the same notes without loading them again.
import { useEffect, useReducer } from "react";

import { Reveal } from "@/components/home/reveal";

type Kind = "default" | "transition";

interface Commit {
  /** The version it produced, which also identifies it. */
  readonly version: number;
  readonly kind: Kind;
}

interface State {
  readonly mounted: boolean;
  readonly status: "idle" | "loading" | "ready";
  readonly notes: number;
  readonly commits: readonly Commit[];
  /** What the store is doing, for the status strip. */
  readonly activity: string;
}

type Action = "toggle" | "settle" | "push";

const SEEDED_NOTES = 2;
/** How long the first read takes. */
const LOAD_MS = 450;

const versionOf = (state: State) => state.commits.at(-1)?.version ?? 0;

const commit = (state: State, kind: Kind): State => ({
  ...state,
  commits: [...state.commits, { kind, version: versionOf(state) + 1 }],
});

const loaded = (notes: number) => `${notes} notes loaded`;

const reduce = (state: State, action: Action): State => {
  if (action === "toggle" && state.mounted) {
    return { ...state, activity: "stopped after microtask", mounted: false };
  }
  if (action === "toggle") {
    return state.status === "idle"
      ? commit(
          {
            ...state,
            activity: "loading notes…",
            mounted: true,
            status: "loading",
          },
          "default"
        )
      : {
          ...state,
          activity:
            state.status === "ready" ? loaded(state.notes) : state.activity,
          mounted: true,
        };
  }
  if (action === "settle" && state.status === "loading") {
    return commit(
      {
        ...state,
        activity: loaded(SEEDED_NOTES),
        notes: SEEDED_NOTES,
        status: "ready",
      },
      "transition"
    );
  }
  if (action === "push" && state.mounted && state.status === "ready") {
    const notes = state.notes + 1;
    return commit({ ...state, activity: loaded(notes), notes }, "transition");
  }
  return state;
};

const initial: State = {
  activity: "nothing is loading",
  commits: [],
  mounted: false,
  notes: 0,
  status: "idle",
};

const summary = (commits: readonly Commit[]) => {
  if (commits.length === 0) {
    return "no commits yet";
  }
  const transitions = commits.filter(
    (entry) => entry.kind === "transition"
  ).length;
  return commits.length === 1
    ? `1 ${commits[0]?.kind} commit`
    : `${commits.length} commits (${transitions} transition)`;
};

// The trace's geometry: the first read steps up, the settle rolls through as a wave, and pushes ride in
// smaller waves after it, cycling through three slots.
const DEFAULT_PATH = "M 30 108 L 118 108 L 130 28 L 210 28";
const SETTLE_PATH =
  "M 210 108 C 250 108, 270 46, 315 46 C 360 46, 385 108, 435 108";
const PUSH_SLOTS = 3;
const pushPath = (slot: number) => {
  const x = 435 + slot * 44;
  return `M ${x} 108 C ${x + 18} 108, ${x + 24} 54, ${x + 44} 54 C ${x + 64} 54, ${x + 70} 108, ${x + 88} 108`;
};
const AXIS = [
  { at: 16, label: "0ms" },
  { at: 116, label: "50ms" },
  { at: 240, label: "100ms" },
  { at: 367, label: "150ms" },
  { at: 494, label: "200ms" },
] as const;

/** A line that draws itself in when it first renders; `key` it by its commit so a new commit replays it. */
const Stroke = ({
  d,
  dashed,
  durationMs,
  tone,
}: {
  readonly d: string;
  readonly dashed: boolean;
  readonly durationMs: number | null;
  readonly tone: "default" | "transition" | "pushed";
}) => {
  const animated = durationMs !== null;
  const drawClass = dashed ? "trace-draw-wipe" : "trace-draw-solid";
  return (
    <path
      className={animated ? `trace-${tone} ${drawClass}` : `trace-${tone}`}
      d={d}
      fill="none"
      pathLength={animated && !dashed ? 1 : undefined}
      strokeDasharray={dashed ? "5 4" : undefined}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
      style={animated ? { animationDuration: `${durationMs}ms` } : undefined}
    />
  );
};

/**
 * Before anything happens the trace shows what a first read looks like, still. From the first commit on, it
 * shows the commits that happened, each drawing in as it lands.
 */
const Trace = ({ commits }: { readonly commits: readonly Commit[] }) => {
  const live = commits.length > 0;
  const first = commits.find((entry) => entry.kind === "default");
  const [settle, ...pushed] = commits.filter(
    (entry) => entry.kind === "transition"
  );
  const pushes = pushed
    .map((entry, index) => ({
      slot: index % PUSH_SLOTS,
      version: entry.version,
    }))
    .slice(-PUSH_SLOTS);
  return (
    <svg
      aria-label="Commit trace over time showing sharp default commits and smooth transition waves"
      fill="none"
      role="img"
      viewBox="0 0 636 144"
    >
      <g className="trace-grid" strokeWidth="1">
        <line x1="0" x2="636" y1="36" y2="36" />
        <line strokeDasharray="4 4" x1="0" x2="636" y1="72" y2="72" />
        <line x1="0" x2="636" y1="108" y2="108" />
        {[127, 254, 381, 508].map((x) => (
          <line key={x} x1={x} x2={x} y1="0" y2="122" />
        ))}
      </g>
      {!live || first !== undefined ? (
        <g key={first?.version ?? "example-default"}>
          <Stroke
            d={DEFAULT_PATH}
            dashed={false}
            durationMs={live ? 420 : null}
            tone="default"
          />
          <text className="trace-label trace-default" x="138" y="22">
            default
          </text>
        </g>
      ) : null}
      {!live || settle !== undefined ? (
        <g key={settle?.version ?? "example-settle"}>
          <Stroke
            d={SETTLE_PATH}
            dashed
            durationMs={live ? 480 : null}
            tone="transition"
          />
          <text className="trace-label trace-transition" x="288" y="38">
            transition
          </text>
        </g>
      ) : null}
      {pushes.map((entry) => (
        <Stroke
          d={pushPath(entry.slot)}
          dashed
          durationMs={250}
          key={entry.version}
          tone="pushed"
        />
      ))}
      <g className="trace-axis">
        {AXIS.map((tick) => (
          <text key={tick.label} x={tick.at} y="136">
            {tick.label}
          </text>
        ))}
      </g>
    </svg>
  );
};

/** A readout value that dips and comes back each time it changes. */
const Value = ({
  ready = false,
  value,
}: {
  readonly ready?: boolean;
  readonly value: string;
}) => (
  <span
    className={ready ? "readout-val swap is-ready" : "readout-val swap"}
    key={value}
  >
    {value}
  </span>
);

export const StoreModel = () => {
  const [state, dispatch] = useReducer(reduce, initial);

  useEffect(() => {
    if (state.status !== "loading") {
      return;
    }
    const timer = window.setTimeout(() => dispatch("settle"), LOAD_MS);
    return () => window.clearTimeout(timer);
  }, [state.status]);

  const subscribers = state.mounted ? 1 : 0;
  const readouts = [
    { label: "status", ready: state.status === "ready", value: state.status },
    { label: "version", value: String(versionOf(state)) },
    { label: "last commit", value: state.commits.at(-1)?.kind ?? "-" },
    { label: "subscribers", value: String(subscribers) },
  ];

  return (
    <Reveal className="store-model-wrap">
      <div className="store-model">
        <div className="store-control-row">
          <button
            aria-pressed={state.mounted}
            className="pill-switch"
            onClick={() => dispatch("toggle")}
            type="button"
          >
            <span aria-hidden="true" className="pill-dot" />
            <span>Show the list</span>
          </button>
          <button
            className="push-btn"
            disabled={!state.mounted || state.status !== "ready"}
            onClick={() => dispatch("push")}
            type="button"
          >
            Push a note from the server
          </button>
        </div>

        <div className="store-info-row">
          <div>
            <div className="store-name">notes.list</div>
            <div className="store-role">resource store</div>
          </div>
          <div aria-live="polite" className="store-readouts">
            {readouts.map((readout) => (
              <div className="readout" key={readout.label}>
                <span className="readout-label">{readout.label}</span>
                <Value ready={readout.ready} value={readout.value} />
              </div>
            ))}
          </div>
        </div>

        <div className="store-status-strip">
          {/* Keyed by what they say, so each change replays the swap. */}
          <span className="swap" key={`subscribers-${subscribers}`}>
            {subscribers === 1 ? "1 subscriber" : "0 subscribers"}
          </span>
          <span className="swap" key={`activity-${state.activity}`}>
            {state.activity}
          </span>
          <span className="swap" key={`commits-${state.commits.length}`}>
            {summary(state.commits)}
          </span>
        </div>
      </div>

      <div className="trace-block">
        <div className="trace-frame">
          <Trace commits={state.commits} />
        </div>
        <div className="trace-legend">
          <span aria-hidden="true" className="trace-swatch" />
          <span className="trace-legend-text">commit trace over time</span>
        </div>
      </div>

      <div className="package-line mt-20">
        Packages: @usespice/core, @usespice/react
      </div>
    </Reveal>
  );
};

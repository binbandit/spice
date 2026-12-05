"use client";
// A small, honest model of one Orni resource store, drawn the way the devtools show it: nothing loads until a
// component reads it, settled data arrives as a transition commit, server pushes only arrive while something
// watches, and the watch stops when the last reader leaves.
import { useEffect, useReducer, useRef } from "react";

type Kind = "default" | "transition" | "note";

interface Entry {
  readonly id: number;
  readonly kind: Kind;
  readonly version: number | null;
  readonly text: string;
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
  | { readonly type: "mount" }
  | { readonly type: "settle" }
  | { readonly type: "push" }
  | { readonly type: "unmount" };

const SEED = ["Groceries", "Ideas for the offsite"];
const PUSHED = [
  "Release checklist",
  "Reply to Sam",
  "Book the venue",
  "Read the RFC",
];

const log = (state: State, kind: Kind, text: string, bump: boolean): State => {
  const version = bump ? state.version + 1 : state.version;
  const entry = {
    id: state.nextId,
    kind,
    text,
    version: kind === "note" ? null : version,
  };
  return {
    ...state,
    log: [entry, ...state.log].slice(0, 5),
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
            true
          )
        : log(observed, "note", "observed again: watch restarted", false);
    }
    case "settle": {
      return state.status === "loading"
        ? log(
            { ...state, notes: SEED, status: "ready" },
            "transition",
            `settled: ${SEED.length} notes`,
            true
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
        true
      );
    }
    case "unmount": {
      return state.mounted
        ? log(
            { ...state, mounted: false },
            "note",
            "unobserved: watch stopped",
            false
          )
        : state;
    }
    default: {
      return state;
    }
  }
};

const initial: State = {
  log: [],
  mounted: false,
  nextId: 0,
  notes: [],
  status: "idle",
  version: 0,
};

const LOAD_MS = 900;

const kindStyle: Record<Kind, string> = {
  default: "bg-fd-primary",
  note: "bg-fd-border",
  transition: "bg-patina",
};

export const DemandDemo = () => {
  const [state, dispatch] = useReducer(reduce, initial);
  const timers = useRef<number[]>([]);

  const later = (ms: number, action: Action) => {
    timers.current.push(window.setTimeout(() => dispatch(action), ms));
  };

  const mount = () => {
    dispatch({ type: "mount" });
    later(LOAD_MS, { type: "settle" });
  };

  // One orchestrated moment: the list mounts, loads, then the server pushes a note. Skipped when the reader
  // asked for reduced motion; they get the settled state and the buttons.
  useEffect(() => {
    const queued = timers.current;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (const action of [{ type: "mount" }, { type: "settle" }] as const) {
        dispatch(action);
      }
    } else {
      queued.push(
        window.setTimeout(() => dispatch({ type: "mount" }), 700),
        window.setTimeout(() => dispatch({ type: "settle" }), 700 + LOAD_MS),
        window.setTimeout(() => dispatch({ type: "push" }), 2900)
      );
    }
    return () => {
      for (const timer of queued) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  const canPush = state.mounted && state.status === "ready";

  return (
    <figure
      aria-label="A live model of a demand-driven store"
      className="relative"
    >
      <div className="border-fd-border bg-fd-background overflow-hidden rounded-[14px] border shadow-[0_1px_0_rgb(0_0_0/0.03),0_24px_48px_-28px_rgb(13_17_23/0.35)] dark:shadow-[0_24px_48px_-24px_rgb(0_0_0/0.7)]">
        <div className="border-fd-border flex items-center justify-between gap-3 border-b px-4 py-3">
          <code className="text-fd-foreground font-mono text-[13px]">
            {"<NoteList />"}
          </code>
          <button
            className="border-fd-border text-fd-foreground hover:bg-fd-accent rounded-md border px-2.5 py-1 text-[13px] font-medium transition-colors"
            onClick={
              state.mounted ? () => dispatch({ type: "unmount" }) : mount
            }
            type="button"
          >
            {state.mounted ? "Hide the list" : "Show the list"}
          </button>
        </div>
        <div
          aria-live="polite"
          className="min-h-[7.5rem] px-4 py-3 text-[15px]"
        >
          {!state.mounted && (
            <p className="text-fd-muted-foreground">
              Nothing on screen reads the notes, so nothing loads.
            </p>
          )}
          {state.mounted && state.status === "loading" && (
            <div
              aria-label="Loading notes"
              className="flex flex-col gap-2.5 pt-1"
            >
              <span className="bg-fd-muted h-3.5 w-40 animate-pulse rounded" />
              <span className="bg-fd-muted h-3.5 w-56 animate-pulse rounded" />
            </div>
          )}
          {state.mounted && state.status === "ready" && (
            <ul className="flex flex-col gap-1.5">
              {state.notes.map((note) => (
                <li className="flex items-center gap-2.5" key={note}>
                  <span
                    aria-hidden="true"
                    className="bg-fd-primary size-1.5 rotate-45"
                  />
                  {note}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="border-fd-border bg-fd-card border-t px-4 py-3 font-mono text-[12.5px] leading-relaxed">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <span className="text-fd-foreground">
              notes.list{" "}
              <span className="text-fd-muted-foreground">resource</span>
            </span>
            <span className="text-fd-muted-foreground flex gap-4">
              <span>
                {state.status === "idle" ? "not loaded" : state.status}
              </span>
              <span>v{state.version}</span>
              <span>
                {state.mounted ? 1 : 0}{" "}
                {state.mounted ? "subscriber" : "subscribers"}
              </span>
            </span>
          </div>
          <ol className="mt-2.5 flex min-h-[6.75rem] flex-col gap-1">
            {state.log.map((entry) => (
              <li
                className="demo-entry flex items-baseline gap-2.5"
                key={entry.id}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 translate-y-[-1px] rounded-full ${kindStyle[entry.kind]}`}
                />
                <span className="text-fd-muted-foreground w-[7.75rem] shrink-0">
                  {entry.kind === "note"
                    ? ""
                    : `v${entry.version} ${entry.kind}`}
                </span>
                <span className="text-fd-foreground min-w-0">{entry.text}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="text-fd-muted-foreground mt-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
        <button
          className="text-fd-primary decoration-fd-primary/40 hover:decoration-fd-primary disabled:text-fd-muted-foreground rounded-md px-0 font-medium underline underline-offset-4 transition-colors disabled:cursor-not-allowed disabled:no-underline"
          disabled={!canPush}
          onClick={() => dispatch({ type: "push" })}
          type="button"
        >
          Push a note from the server
        </button>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="bg-fd-primary size-2 rounded-full"
            />
            default
          </span>
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="bg-patina size-2 rounded-full"
            />
            transition
          </span>
        </span>
      </div>
      {!canPush && state.status === "ready" && (
        <p className="sr-only">
          Show the list to start the server watch; pushes only arrive while
          something reads it.
        </p>
      )}
    </figure>
  );
};

import type { RenderSubject } from "@usespice/core";
import {
  Profiler,
  useCallback,
  useInsertionEffect,
  useLayoutEffect,
  useRef,
} from "react";
import type { ProfilerOnRenderCallback, ReactNode } from "react";

import type { EntryRecord } from "@/catalog/records";
import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import { useRoot } from "@/react/context";

/** The home view's subject: it is no entrypoint, and budgets know it as `home`. */
export const HOME_SUBJECT: RenderSubject = Object.freeze({
  boundary: "home",
  budgetId: "home",
  entrypoint: null,
  link: null,
  slot: "workspace",
});

// Per link, so a view's (or layout's) subject keeps its identity across renders.
const subjects = new WeakMap<Link, Map<string, RenderSubject>>();

/**
 * The subject of `owner`'s view, or (`part: "layout"`) of its `layout.tsx`, showing `link`. Inside a tile the
 * boundary also names the tab (`<boundary>#<link>`), so each tile's view is its own.
 */
export const subjectOf = (
  owner: EntryRecord,
  link: Link,
  options: { readonly part: "view" | "layout"; readonly tile: boolean }
): RenderSubject => {
  const cached = subjects.get(link) ?? new Map<string, RenderSubject>();
  subjects.set(link, cached);
  const key = `${options.part}:${owner.id}:${String(options.tile)}`;
  const known = cached.get(key);
  if (known !== undefined) {
    return known;
  }
  const text = locationText(link);
  const prefix = options.part === "layout" ? "layout:" : "";
  const boundary = `${prefix}${owner.id}`;
  const subject: RenderSubject = {
    boundary: options.tile ? `${boundary}#${text ?? ""}` : boundary,
    budgetId: `${prefix}${owner.budgetId}`,
    entrypoint: owner.id,
    link: text,
    slot: link.surface,
  };
  cached.set(key, subject);
  return subject;
};

/**
 * Times a view's (or a layout's) renders with a `<Profiler>` and notes when it leaves the screen (and, for the first
 * workspace view or home, when it first commits). The profiler stays in the tree whether anything listens or not, so turning
 * tracing on never remounts a view; with nothing listening no event is built.
 */
export const TracedView = ({
  children,
  presents = false,
  tile = false,
  subject,
}: {
  readonly subject: RenderSubject;
  /** A workspace view or home: its first commit is the app's first presentation. */
  readonly presents?: boolean;
  readonly tile?: boolean;
  readonly children: ReactNode;
}) => {
  const { renders } = useRoot("TracedView").internals;
  const mounted = useRef(false);
  const onRender = useCallback<ProfilerOnRenderCallback>(
    (_id, phase, actualMs, baseMs, startMs, commitMs) => {
      if (renders.active) {
        renders.render(subject, phase, startMs, actualMs, baseMs);
        if (tile) {
          renders.tileCommit?.(subject, phase, commitMs);
        }
      }
    },
    [renders, subject, tile]
  );
  // A layout effect runs in the commit that shows the view, and its cleanup in the one that hides or removes it.
  useLayoutEffect(() => {
    // Activity reveals and non-profiling builds can commit without a Profiler callback.
    if (tile && renders.tileCommit !== undefined) {
      renders.tileCommit(
        subject,
        mounted.current ? "update" : "mount",
        performance.now()
      );
      mounted.current = true;
    }
    if (presents && !renders.presented) {
      renders.presentedFirst(subject, performance.now());
    }
    return () => {
      if (renders.active) {
        renders.viewDismissed(subject, performance.now());
      }
    };
  }, [presents, renders, subject, tile]);
  return (
    <Profiler id={subject.boundary} onRender={onRender}>
      {children}
    </Profiler>
  );
};

interface Shown {
  readonly id: number;
  readonly atMs: number;
}

/**
 * Wraps a view's loading fallback: stamps the moment it is inserted (an insertion effect runs right before React
 * mutates the DOM) and, when the fallback leaves, how long it showed (a layout effect's cleanup runs in the commit
 * that removes it).
 */
export const TracedFallback = ({
  children,
  subject,
}: {
  readonly subject: RenderSubject;
  readonly children: ReactNode;
}) => {
  const { renders } = useRoot("TracedFallback").internals;
  const shown = useRef<Shown | null>(null);
  useInsertionEffect(() => {
    if (renders.active) {
      const atMs = performance.now();
      shown.current = { atMs, id: renders.fallbackShown(subject, atMs) };
    }
  }, [renders, subject]);
  useLayoutEffect(
    () => () => {
      const stamp = shown.current;
      shown.current = null;
      if (stamp !== null) {
        renders.fallbackDismissed(
          subject,
          stamp.id,
          stamp.atMs,
          performance.now()
        );
      }
    },
    [renders, subject]
  );
  return children;
};

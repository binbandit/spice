import { useRenderCommitted } from "@usespice/react";
import {
  addTransitionType,
  startTransition,
  useMemo,
  ViewTransition,
} from "react";
import type { ReactNode } from "react";

export interface PaneNavigation {
  /** Commits a pane change as a transition tagged `direction`, then focuses `focus()` in the pane `paneKey`. */
  readonly navigate: (request: {
    readonly direction: string;
    readonly commit: () => void;
    readonly paneKey: string;
    readonly focus: () => HTMLElement | null;
  }) => void;
}

interface PendingFocus {
  readonly paneKey: string;
  readonly focus: () => HTMLElement | null;
}

// The focus a navigation asked for waits here until the pane it names commits.
const pendingFocus = new WeakMap<PaneNavigation, PendingFocus>();

/** A stable navigator for in-pane transitions (push and pop between a list and its detail, say). */
export const usePaneTransition = (): PaneNavigation =>
  useMemo(() => {
    const navigation: PaneNavigation = {
      navigate: ({ commit, direction, focus, paneKey }) => {
        pendingFocus.set(navigation, { focus, paneKey });
        startTransition(() => {
          addTransitionType(direction);
          commit();
        });
      },
    };
    return navigation;
  }, []);

export interface PaneTransitionClasses {
  readonly push: { readonly enter: string; readonly exit: string };
  readonly pop: { readonly enter: string; readonly exit: string };
}

/** Animates the content of one pane between keys with the push and pop classes, and restores focus after. */
export const PaneTransition = ({
  children,
  classes,
  navigation,
  paneKey,
}: {
  readonly classes: PaneTransitionClasses;
  readonly navigation: PaneNavigation;
  readonly paneKey: string;
  readonly children?: ReactNode;
}) => {
  useRenderCommitted(() => {
    const pending = pendingFocus.get(navigation);
    if (pending?.paneKey === paneKey) {
      pendingFocus.delete(navigation);
      pending.focus()?.focus();
    }
  });
  return (
    <ViewTransition
      enter={{
        default: "none",
        pop: classes.pop.enter,
        push: classes.push.enter,
      }}
      exit={{ default: "none", pop: classes.pop.exit, push: classes.push.exit }}
      key={paneKey}
    >
      {children}
    </ViewTransition>
  );
};

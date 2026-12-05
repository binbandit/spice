import {
  useCommittedCallback,
  useStoreValue,
  useVisibleCoupling,
} from "@usespice/react";
import { use, useContext, useMemo } from "react";
import type { ComponentType } from "react";

import type { TranscriptCardEntry } from "@/catalog/catalog";
import { cardRecordOf } from "@/catalog/records";
import type { Surfaces } from "@/catalog/surfaces";
import { ScopeContext, useFrame, useRoot } from "@/react/context";
import { LeaveGuardOutsideViewError } from "@/react/leave-guard-outside-view-error";
import type { TranscriptCardProps } from "@/react/props";
import type { RegisteredSurfaces } from "@/react/register";
import type { LeaveGuard } from "@/runtime/guards";
import type { NavigationActions, NavigationRuntime } from "@/runtime/runtime";
import type { PresentedState } from "@/state/presented";
import type { TilesetReader } from "@/tiles/types";

/** The runtime of the app `<Spice.Root>` shows, typed by the registered app's slots. */
export function useNavigationRuntime(): NavigationRuntime<RegisteredSurfaces>;
export function useNavigationRuntime(): NavigationRuntime {
  return useRoot("useNavigationRuntime").app.runtime;
}

export const useNavigationActions = (): NavigationActions =>
  useRoot("useNavigationActions").app.runtime.actions;

/** The actions apps navigate with: `rekey` (moving follow memory) stays on `useNavigationActions`. */
export type AppActions = Omit<NavigationActions, "rekey">;

export type AppNavigation<S extends Surfaces = RegisteredSurfaces> =
  AppActions & PresentedState<S> & { readonly tilesets: TilesetReader };

const appActionsOf = ({ rekey, ...actions }: NavigationActions): AppActions =>
  actions;

/**
 * The actions with what the root committed: each slot's links (typed by the registered app's slots: a single
 * slot is `Link | null`, a stack `readonly Link[]`), pending opens, history and its targets.
 */
export function useAppNavigation(): AppNavigation;
export function useAppNavigation(): AppNavigation<Surfaces> {
  const { runtime } = useRoot("useAppNavigation").app;
  const { presented } = useFrame("useAppNavigation");
  return useMemo(
    () => ({
      ...presented,
      ...appActionsOf(runtime.actions),
      tilesets: runtime.tilesets,
    }),
    [presented, runtime]
  );
}

/**
 * Asks `guard.confirm` before a navigation takes this view (or tile) away while `guard.active`. Guards only hold
 * while visible (a hidden retained view never blocks), and always see the latest committed props.
 */
export const useLeaveGuard = (guard: LeaveGuard): void => {
  const { internals } = useRoot("useLeaveGuard");
  const scope = useContext(ScopeContext);
  if (scope === null) {
    throw new LeaveGuardOutsideViewError();
  }
  const read = useCommittedCallback(() => guard);
  const { guards } = internals;
  useVisibleCoupling(() => guards.register(scope, read), [guards, scope, read]);
};

/** The tile texts `slot` keeps mounted: the shown ones, then the kept ones. */
export const useMountedTiles = (slot: string): readonly string[] => {
  const { keep } = useRoot("useMountedTiles").internals;
  return useStoreValue(keep.mounted(slot));
};

/** A discovered card's view, suspending until its chunk has loaded (wrap the transcript in `<Suspense>`). */
export const useTranscriptCard = (
  card: TranscriptCardEntry
): ComponentType<TranscriptCardProps> => {
  // React reads the loaded component off the thenable itself; its types only take a plain thenable here.
  const loading: PromiseLike<ComponentType<TranscriptCardProps>> =
    cardRecordOf(card).view.load();
  return use(loading);
};

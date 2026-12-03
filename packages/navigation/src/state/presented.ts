import { slotNames } from "@/catalog/surfaces";
import type { SlotKind, Surfaces } from "@/catalog/surfaces";
import type { Link } from "@/links/link";
import { linksOf, topOf } from "@/state/committed";
import type { Committed } from "@/state/committed";
import { stepTarget } from "@/state/history";
import type {
  CanonicalState,
  History,
  HistoryEntry,
  NavCause,
  SlotState,
} from "@/state/types";

/** How a slot presents: a single slot its link or nothing, a stack its links (empty when nothing is open). */
export type SlotValue<Kind extends SlotKind> = Kind extends "stack"
  ? readonly Link[]
  : Link | null;

/** Each slot's presented value, typed per slot when the slots are known (from `declareSurfaces`). */
export type PresentedSlots<S extends Surfaces> = string extends keyof S
  ? Readonly<Record<string, unknown>>
  : { readonly [Slot in keyof S]: SlotValue<S[Slot]> };

/** What React and the `navigation` store see: a field per slot, plus these. */
export type PresentedState<S extends Surfaces = Surfaces> =
  PresentedSlots<S> & {
    readonly workspace: Link | null;
    readonly overlay: Link | null;
    readonly canGoBack: boolean;
    readonly canGoForward: boolean;
    readonly backLocation: HistoryEntry | null;
    readonly forwardLocation: HistoryEntry | null;
    readonly recent: CanonicalState["recent"];
    readonly pending: Readonly<Record<string, boolean>>;
    /** Per slot, the link whose `resolve` hook is running (a Link shows itself busy while it matches). */
    readonly pendingLinks: Readonly<Record<string, Link | null>>;
    readonly history: History;
    readonly cause: NavCause;
  };

/** A slot's committed links as its kind presents them; the same object while they do not change. */
const presentedValue = (
  kind: SlotKind | undefined,
  committed: Committed
): Link | null | readonly Link[] =>
  kind === "stack" ? linksOf(committed) : topOf(committed);

/** `now` per slot, or `previous` itself when every slot reads the same. */
const shared = <T>(
  slots: readonly string[],
  previous: Readonly<Record<string, T>> | undefined,
  now: Readonly<Record<string, T>>
): Readonly<Record<string, T>> =>
  previous !== undefined && slots.every((slot) => previous[slot] === now[slot])
    ? previous
    : now;

const perSlot = <T>(
  state: CanonicalState,
  slots: readonly string[],
  read: (slot: SlotState | undefined) => T
): Readonly<Record<string, T>> =>
  Object.fromEntries(slots.map((slot) => [slot, read(state.surfaces[slot])]));

type Targets = Pick<
  PresentedState,
  "backLocation" | "forwardLocation" | "canGoBack" | "canGoForward"
>;

const targets = (state: CanonicalState): Targets => {
  const entryAt = (step: number) => {
    const index = stepTarget(state.history, step, state.kinds);
    return index === null ? null : (state.history.entries[index] ?? null);
  };
  const backLocation = entryAt(-1);
  const forwardLocation = entryAt(1);
  return {
    backLocation,
    canGoBack: backLocation !== null,
    canGoForward: forwardLocation !== null,
    forwardLocation,
  };
};

const unchanged = (
  previous: PresentedState,
  state: CanonicalState,
  slots: readonly string[]
): boolean =>
  previous.recent === state.recent &&
  previous.history === state.history &&
  previous.cause === state.cause &&
  slots.every(
    (slot) =>
      previous[slot] ===
      presentedValue(state.kinds[slot], state.surfaces[slot]?.committed ?? null)
  );

/** Projects the canonical state, sharing every unchanged part with `previous` (the same object when nothing moved). */
export const presentState = (
  state: CanonicalState,
  previous: PresentedState | null
): PresentedState => {
  const slots = slotNames(state.kinds);
  const pending = shared(
    slots,
    previous?.pending,
    perSlot(state, slots, (slot) => (slot?.pending ?? null) !== null)
  );
  const pendingLinks = shared(
    slots,
    previous?.pendingLinks,
    perSlot(state, slots, (slot) =>
      slot?.pending?.resolving === true ? slot.pending.link : null
    )
  );
  if (
    previous !== null &&
    previous.pending === pending &&
    previous.pendingLinks === pendingLinks &&
    unchanged(previous, state, slots)
  ) {
    return previous;
  }
  const historyTargets =
    previous !== null && previous.history === state.history
      ? previous
      : targets(state);
  return {
    ...Object.fromEntries(
      slots.map((slot) => [
        slot,
        presentedValue(
          state.kinds[slot],
          state.surfaces[slot]?.committed ?? null
        ),
      ])
    ),
    backLocation: historyTargets.backLocation,
    canGoBack: historyTargets.canGoBack,
    canGoForward: historyTargets.canGoForward,
    cause: state.cause,
    forwardLocation: historyTargets.forwardLocation,
    history: state.history,
    overlay: topOf(state.surfaces.overlay?.committed ?? null),
    pending,
    pendingLinks,
    recent: state.recent,
    workspace: topOf(state.surfaces.workspace?.committed ?? null),
  };
};

import { slotNames } from "@/catalog/surfaces";
import type { Link } from "@/links/link";
import type { Departure } from "@/runtime/guards";
import type { Committed } from "@/state/committed";
import type { NavigationStore } from "@/state/store";
import type { CanonicalState, NavigationCommand } from "@/state/types";

const committedOf = (
  state: CanonicalState
): Readonly<Record<string, Committed>> =>
  Object.fromEntries(
    slotNames(state.kinds).map((slot) => [
      slot,
      state.surfaces[slot]?.committed ?? null,
    ])
  );

/** What `command` would take away from the slots, judged against the state right now. */
export const departureOf = (
  store: NavigationStore,
  command: NavigationCommand,
  tabs: readonly Link[] = []
): Departure => ({
  after: committedOf(store.preview(command)),
  before: committedOf(store.getCanonicalSnapshot()),
  tabs,
});

/** A departure between two states (a history restore). */
export const departureBetween = (
  before: CanonicalState,
  after: Readonly<Record<string, Committed>>,
  tabs: readonly Link[] = []
): Departure => ({ after, before: committedOf(before), tabs });

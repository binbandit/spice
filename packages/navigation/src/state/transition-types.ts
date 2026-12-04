import { VIEW_TRANSITION_PREFIX } from "@/brand";
import { sameContent } from "@/state/committed";
import type {
  CanonicalState,
  NavCause,
  NavigationCommand,
} from "@/state/types";

const typeOf = (name: string): string => `${VIEW_TRANSITION_PREFIX}:${name}`;

// Boot and restore show what was already there, so they animate nothing.
const BY_CAUSE: Readonly<Record<NavCause, readonly string[]>> = {
  back: [typeOf("back")],
  boot: [],
  close: [typeOf("close")],
  forward: [typeOf("forward")],
  open: [typeOf("open")],
  replace: [typeOf("replace")],
  restore: [],
};

const SLOT_COMMANDS: ReadonlySet<NavigationCommand["kind"]> = new Set([
  "open",
  "push",
  "pop",
  "close",
  "present",
]);

const changed = (
  previous: CanonicalState,
  next: CanonicalState,
  slot: string
): boolean =>
  !sameContent(
    previous.surfaces[slot]?.committed ?? null,
    next.surfaces[slot]?.committed ?? null
  );

/**
 * The view-transition types of a transition commit: the cause, plus `<prefix>:workspace-only` or
 * `<prefix>:overlay-only` when just one of them changed. Nothing when neither did (a side-slot open), so a running
 * view transition is left alone.
 */
export const transitionTypes = (
  previous: CanonicalState,
  command: NavigationCommand,
  next: CanonicalState
): readonly string[] => {
  const workspace = changed(previous, next, "workspace");
  const overlay = changed(previous, next, "overlay");
  if (!(workspace || overlay)) {
    return [];
  }
  const base = SLOT_COMMANDS.has(command.kind) ? BY_CAUSE[next.cause] : [];
  if (workspace && overlay) {
    return base;
  }
  return [...base, typeOf(workspace ? "workspace-only" : "overlay-only")];
};

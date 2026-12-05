// Type-checked, never run: an app registered once types the React hooks with its own slots. This lives in its own
// program because the augmentation is global to whatever compiles it.
import { createStore } from "@usespice/core";
import {
  createSpiceApp,
  declareSurfaces,
  useAppNavigation,
} from "@usespice/navigation";
import type { Link } from "@usespice/navigation";

const ignore = (): undefined => undefined;

const app = createSpiceApp([], {
  navigation: {
    facts: createStore({}, { name: "facts" }),
    onEntrypointError: ignore,
  },
  surfaces: declareSurfaces({ panel: "stack", rhs: "single" }),
});

declare module "@usespice/navigation" {
  interface Register {
    app: typeof app;
  }
}

export const NavigationProbe = () => {
  const navigation = useAppNavigation();
  const workspace: Link | null = navigation.workspace;
  const panel: readonly Link[] = navigation.panel;
  const rhs: Link | null = navigation.rhs;
  // @ts-expect-error a single slot is never a list
  const notAList: readonly Link[] = navigation.rhs;
  // @ts-expect-error a slot the app does not declare
  const missing: unknown = navigation.sidebar;
  // @ts-expect-error rekey moves follow memory; it is on useNavigationActions
  navigation.rekey("rhs", { from: "a", to: "b" });
  return [workspace, panel, rhs, notAList, missing] as const;
};

export const misspelledOptions = () =>
  // @ts-expect-error options name only declared slots
  declareSurfaces({ panel: "stack" }, { retain: { panle: 1 } });

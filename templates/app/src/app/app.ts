// Builds the app: stores from ports, then navigation over the screens in src/features.
import { createStore, createStores } from "@orni/core";
import type { Measures } from "@orni/core";
import { createOrniApp } from "@orni/navigation";
import { modules } from "virtual:orni/catalog";

import type { AppDeps } from "@/app/deps";
import { createPorts } from "@/app/ports";
import type { AppPorts } from "@/app/ports";
import { declarations } from "@/app/stores";

export interface AppOptions {
  readonly ports?: AppPorts;
  /** The devtools timing sink, in development. */
  readonly measures?: Measures;
}

export const createApp = ({
  ports = createPorts(),
  measures,
}: AppOptions = {}) => {
  const stores = createStores(
    declarations,
    ports,
    measures === undefined ? {} : { measures }
  );
  const deps: AppDeps = { stores };
  return createOrniApp(modules, {
    stores,
    navigation: {
      // Availability policies read facts; this app has none yet (add signed-in state, plans, flags here).
      facts: createStore({}, { name: "app.facts" }),
      deps,
      onEntrypointError: ({ entrypointId, phase, error }) => {
        console.error(`${entrypointId} failed during ${phase}`, error);
      },
    },
  });
};

export type App = ReturnType<typeof createApp>;

// Types useAppNavigation() from this app's slots (each declared slot: one Link or null, or a stack of links).
declare module "@orni/navigation" {
  interface Register {
    app: App;
  }
}

// Entry. In development the devtools hook must exist before the first store, so it loads first.
import type { Measures } from "@orni/core";

import "@/styles.css";

const startDevtools = async (): Promise<Measures> => {
  await import("@orni/devtools/install");
  const { connectBridge } = await import("@orni/devtools");
  const { mountDevtoolsOverlay } = await import("@orni/devtools/panel");
  const { collector } = mountDevtoolsOverlay();
  // Lets coding agents inspect this page with the orni-devtools CLI.
  connectBridge();
  return collector.measures;
};

const start = async () => {
  const measures = import.meta.env.DEV ? await startDevtools() : undefined;
  const { boot } = await import("@/app/boot");
  boot(measures === undefined ? {} : { measures });
};

void start();

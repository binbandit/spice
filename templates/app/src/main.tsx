// Entry. In development the devtools hook must exist before the first store, so it loads first.
import type { Measures } from "@usespice/core";

import "@/styles.css";

const startDevtools = async (): Promise<Measures> => {
  await import("@usespice/devtools/install");
  const { connectBridge } = await import("@usespice/devtools");
  const { mountDevtoolsOverlay } = await import("@usespice/devtools/panel");
  const { collector } = mountDevtoolsOverlay();
  // Lets coding agents inspect this page with the spice-devtools CLI.
  connectBridge();
  return collector.measures;
};

const start = async () => {
  const measures = import.meta.env.DEV ? await startDevtools() : undefined;
  const { boot } = await import("@/app/boot");
  boot(measures === undefined ? {} : { measures });
};

void start();

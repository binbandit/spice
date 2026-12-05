import { useStoreValue } from "@usespice/react";
import { createContext, use } from "react";

import type { PanelClient, PanelState } from "@/panel/client";

export const PanelClientContext = createContext<PanelClient | null>(null);

export const usePanelClient = (): PanelClient => {
  const client = use(PanelClientContext);
  if (client === null) {
    throw new Error("panel components render inside <DevtoolsPanel>");
  }
  return client;
};

export const usePanelState = <Selected>(
  select: (state: PanelState) => Selected
): Selected => useStoreValue(usePanelClient().state, select);

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { createApp } from "@/app/app";
import type { AppOptions } from "@/app/app";
import { Root } from "@/app/root";

export const boot = (options: AppOptions) => {
  const container = document.querySelector("#root");
  if (container === null) {
    throw new Error("index.html needs a #root element");
  }
  createRoot(container).render(
    <StrictMode>
      <Root app={createApp(options)} />
    </StrictMode>
  );
};

import { connectBrowserHistory } from "@usespice/navigation/browser";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { createApp } from "@/app/app";
import type { AppOptions } from "@/app/app";
import { Root } from "@/app/root";
import { fromUrl, toUrl } from "@/app/urls";

export const boot = (options: AppOptions) => {
  const container = document.querySelector("#root");
  if (container === null) {
    throw new Error("index.html needs a #root element");
  }
  const app = createApp(options);
  // Real URLs: the address bar follows the workspace, and back and forward move through the app's history.
  connectBrowserHistory(app.runtime, { fromUrl, toUrl });
  createRoot(container).render(
    <StrictMode>
      <Root app={app} />
    </StrictMode>
  );
};

// The dev playground: a small Dune app with the overlay, a standalone panel page, and the agent bridge.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { duneDevtools } from "./src/vite/plugin.ts";

export default defineConfig({
  build: {
    rollupOptions: { input: ["dev/index.html", "dev/panel.html"] },
  },
  plugins: [react(), duneDevtools()],
  // Each workspace package resolves its own `@/` imports through its tsconfig.
  resolve: { tsconfigPaths: true },
  root: ".",
  server: { port: 5199, strictPort: true },
});

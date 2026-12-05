// The dev playground: a small Spice app with the overlay, a standalone panel page, and the agent bridge.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { spiceDevtools } from "./src/vite/plugin.ts";

export default defineConfig({
  build: {
    rollupOptions: { input: ["dev/index.html", "dev/panel.html"] },
  },
  plugins: [react(), spiceDevtools()],
  // Each workspace package resolves its own `@/` imports through its tsconfig.
  resolve: { tsconfigPaths: true },
  root: ".",
  server: { port: 5199, strictPort: true },
});

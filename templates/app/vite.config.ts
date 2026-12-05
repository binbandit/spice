import tailwindcss from "@tailwindcss/vite";
import { spiceDevtools } from "@usespice/devtools/vite";
import { spice } from "@usespice/navigation/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // spice() discovers src/features/**/entrypoint.ts; spiceDevtools() runs the agent bridge in `vite dev` only.
  plugins: [react(), tailwindcss(), spice(), spiceDevtools()],
  resolve: { tsconfigPaths: true },
  worker: { format: "es" },
});

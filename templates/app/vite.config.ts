import { orniDevtools } from "@orni/devtools/vite";
import { orni } from "@orni/navigation/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // orni() discovers src/features/**/entrypoint.ts; orniDevtools() runs the agent bridge in `vite dev` only.
  plugins: [react(), tailwindcss(), orni(), orniDevtools()],
  resolve: { tsconfigPaths: true },
  worker: { format: "es" },
});

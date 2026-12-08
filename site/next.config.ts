import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";

import { basePath } from "./src/lib/shared";

// A static export for GitHub Pages, served from https://binbandit.github.io/spice/.
const config: NextConfig = {
  // `next dev` would otherwise write an AGENTS.md into the site; the repo's own AGENTS.md covers the site.
  agentRules: false,
  basePath,
  experimental: { agentUpgrade: false },
  images: { unoptimized: true },
  output: "export",
  reactStrictMode: true,
  // Pages serves `docs/concepts/index.html` for `/docs/concepts/`, so every route is a folder.
  trailingSlash: true,
};

export default createMDX()(config);

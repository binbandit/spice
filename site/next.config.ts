import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";

import { basePath } from "./src/lib/shared";

// A static export for GitHub Pages, served from https://binbandit.github.io/orni/.
const config: NextConfig = {
  basePath,
  images: { unoptimized: true },
  output: "export",
  reactStrictMode: true,
  // Pages serves `docs/concepts/index.html` for `/docs/concepts/`, so every route is a folder.
  trailingSlash: true,
};

export default createMDX()(config);

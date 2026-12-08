// Copies the brand files the site serves (favicons, the mark, the OG image) from assets/logo into public/brand,
// and writes public/llms.txt with live site / GitHub URLs so agents can fetch https://binbandit.github.io/spice/llms.txt.
import { statSync } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { routeOf } from "@/lib/markdown";
import { githubFileUrl, siteUrl } from "@/lib/shared";

const repoRoot = path.resolve(import.meta.dir, "../..");
const from = path.join(repoRoot, "assets/logo");
const publicDir = path.resolve(import.meta.dir, "../public");
const to = path.join(publicDir, "brand");

// Clean first so renamed or removed brand files never linger in local builds.
await rm(to, { force: true, recursive: true });
await mkdir(to, { recursive: true });
await Promise.all(
  [
    "spice-mark.svg",
    "favicon-16.png",
    "favicon-32.png",
    "spice-logo-light.png",
    "spice-logo-dark.png",
    "spice-og.png",
  ].map((file) => cp(path.join(from, file), path.join(to, file)))
);

// Rewrite repo-relative markdown links in llms.txt to full live URLs (site pages where published, GitHub otherwise).
const MARKDOWN_LINK = /\[(?<label>[^\]]+)\]\((?<url>[^)]+)\)/gu;
const EXTERNAL = /^(?:[a-z][a-z+.-]*:|\/\/|#)/iu;

const llms = await readFile(path.join(repoRoot, "llms.txt"), "utf-8");
const publishedLlms = llms.replaceAll(
  MARKDOWN_LINK,
  (full, label: string, rawUrl: string) => {
    if (EXTERNAL.test(rawUrl)) {
      return full;
    }
    const [target = "", hash] = rawUrl.split("#");
    const clean = path.posix.normalize(target).replace(/\/$/u, "");
    const anchor = hash === undefined ? "" : `#${hash}`;
    const route = routeOf(clean);
    if (route !== null) {
      return `[${label}](${siteUrl}${route}/${anchor})`;
    }
    let kind: "blob" | "tree" = "blob";
    try {
      if (statSync(path.join(repoRoot, clean)).isDirectory()) {
        kind = "tree";
      }
    } catch {
      kind = "blob";
    }
    return `[${label}](${githubFileUrl(clean, kind)}${anchor})`;
  }
);
await writeFile(path.join(publicDir, "llms.txt"), publishedLlms);

// Checks the static export: every internal href/src under the base path resolves to a file in out/, and every
// #fragment on an internal page link names an id on that page. External links are listed, not fetched.
import { readdir } from "node:fs/promises";
import path from "node:path";

import { basePath } from "@/lib/shared";

const out = path.join(import.meta.dir, "..", "out");
const ATTRIBUTE = /\s(?:href|src)="(?<url>[^"]+)"/gu;
const ID = /\sid="(?<id>[^"]+)"/gu;

const files = new Set(await readdir(out, { recursive: true }));
const pages = new Map(
  await Promise.all(
    [...files]
      .filter((file) => file.endsWith(".html"))
      .map(
        async (file) =>
          [file, await Bun.file(path.join(out, file)).text()] as const
      )
  )
);
const idsByPage = new Map(
  [...pages].map(([file, text]) => [
    file,
    new Set([...text.matchAll(ID)].map((match) => match.groups?.id ?? "")),
  ])
);

/** The export file a site URL serves, or null when it is outside the base path. */
const fileOf = (pathname: string) => {
  if (!pathname.startsWith(`${basePath}/`)) {
    return null;
  }
  const local = decodeURIComponent(pathname.slice(basePath.length + 1));
  return local === "" || local.endsWith("/") ? `${local}index.html` : local;
};

const failures: string[] = [];
const external = new Set<string>();
let checked = 0;

for (const [page, text] of pages) {
  const pageUrl = new URL(
    `${basePath}/${page.replace(/index\.html$/u, "")}`,
    "https://site.test"
  );
  for (const match of text.matchAll(ATTRIBUTE)) {
    const raw = (match.groups?.url ?? "").replaceAll("&amp;", "&");
    if (/^(?:mailto|data|javascript):/u.test(raw)) {
      continue;
    }
    const url = new URL(raw, pageUrl);
    if (url.origin !== pageUrl.origin) {
      external.add(url.href);
      continue;
    }
    checked += 1;
    const file = fileOf(url.pathname);
    if (file === null || !files.has(file)) {
      failures.push(`${page}: ${raw} (no file)`);
      continue;
    }
    const fragment = decodeURIComponent(url.hash.slice(1));
    const ids = idsByPage.get(file);
    if (fragment !== "" && ids !== undefined && !ids.has(fragment)) {
      failures.push(`${page}: ${raw} (no #${fragment})`);
    }
  }
}

console.log(
  `${pages.size} pages, ${checked} internal links and assets checked, ${external.size} external links`
);
for (const href of [...external].toSorted()) {
  console.log(`  external ${href}`);
}
if (failures.length > 0) {
  console.error(`${failures.length} broken:\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log("no broken internal links");

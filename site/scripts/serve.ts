// Serves the static export the way GitHub Pages will: under /orni/, folders as their index.html, and
// 404.html for anything missing. `bun run serve [port]` after `bun run build`.
import path from "node:path";

import { basePath } from "@/lib/shared";

const root = path.resolve(import.meta.dir, "../out");
const port = Number(process.argv[2] ?? 4173);

const fileFor = async (pathname: string) => {
  const relative = decodeURIComponent(pathname.slice(basePath.length));
  const candidates =
    relative.endsWith("/") || relative === ""
      ? [`${relative}/index.html`]
      : [relative, `${relative}/index.html`];
  for (const candidate of candidates) {
    const file = Bun.file(path.join(root, candidate));
    // oxlint-disable-next-line no-await-in-loop -- the first existing candidate wins
    if (await file.exists()) {
      return file;
    }
  }
  return null;
};

const server = Bun.serve({
  fetch: async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/" || pathname === basePath) {
      return Response.redirect(`${basePath}/`, 302);
    }
    const file = pathname.startsWith(`${basePath}/`)
      ? await fileFor(pathname)
      : null;
    if (file !== null) {
      return new Response(file);
    }
    return new Response(Bun.file(path.join(root, "404.html")), {
      headers: { "content-type": "text/html" },
      status: 404,
    });
  },
  port,
});

console.info(`Serving ${root} at ${server.url.origin}${basePath}/`);

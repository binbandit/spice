// Serves the static export the way GitHub Pages will: under /spice/, folders as their index.html, 404.html for
// anything missing, and text gzipped, so what loads here weighs what readers download.
// `bun run serve [port]` after `bun run build`.
import path from "node:path";

import type { BunFile } from "bun";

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

const COMPRESSIBLE = /^(?:text\/|application\/(?:javascript|json)|image\/svg)/u;

const respond = async (request: Request, file: BunFile, status = 200) => {
  const accepts = request.headers.get("accept-encoding")?.includes("gzip");
  if (accepts !== true || !COMPRESSIBLE.test(file.type)) {
    return new Response(file, { status });
  }
  return new Response(Bun.gzipSync(await file.bytes()), {
    headers: {
      "content-encoding": "gzip",
      "content-type": file.type,
      vary: "accept-encoding",
    },
    status,
  });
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
    return file === null
      ? respond(request, Bun.file(path.join(root, "404.html")), 404)
      : respond(request, file);
  },
  port,
});

console.info(`Serving ${root} at ${server.url.origin}${basePath}/`);

import { PRELOAD_MANIFEST } from "@/brand";
import type { PreloadGroups } from "@/vite/preload";

export interface PreloadOptions {
  readonly document?: Document;
  readonly fetch?: (
    url: string,
    options: { signal: AbortSignal }
  ) => Promise<Response>;
  /** Maximum time to wait for the optional manifest, including the body. */
  readonly timeoutMs?: number;
}

const isManifest = (value: unknown): value is PreloadGroups =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every(
    (files) =>
      Array.isArray(files) &&
      files.every((file: unknown) => typeof file === "string")
  );

const readManifest = async (
  url: string,
  fetchManifest: NonNullable<PreloadOptions["fetch"]>,
  signal: AbortSignal
): Promise<PreloadGroups> => {
  const response = await fetchManifest(url, { signal });
  if (!response.ok) {
    return {};
  }
  const manifest: unknown = await response.json();
  return isManifest(manifest) ? manifest : {};
};

const load = async (
  base: string,
  options: PreloadOptions
): Promise<PreloadGroups> => {
  const controller = new AbortController();
  const timeout = Promise.withResolvers<PreloadGroups>();
  const timer = setTimeout(() => {
    timeout.resolve({});
    controller.abort();
  }, options.timeoutMs ?? 1000);
  try {
    return await Promise.race([
      readManifest(
        new URL(PRELOAD_MANIFEST, base).href,
        options.fetch ?? fetch,
        controller.signal
      ),
      timeout.promise,
    ]);
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
};

/** Fetch the optional build manifest and hint the browser about only the requested groups. */
export const preloadGroups = async (
  names: readonly string[],
  options: PreloadOptions = {}
): Promise<PreloadGroups> => {
  const page = options.document ?? globalThis.document;
  if (!page || names.length === 0) {
    return {};
  }
  const base = page.baseURI;
  const manifest = await load(base, options);
  const seen = new Set(
    [
      ...page.querySelectorAll<HTMLLinkElement>(
        'link[rel="modulepreload"], link[rel="preload"][as="style"]'
      ),
    ].map((link) => link.href)
  );
  for (const name of names) {
    const files = Object.hasOwn(manifest, name) ? manifest[name] : undefined;
    for (const file of files ?? []) {
      const url = URL.parse(file, base);
      if (url === null || seen.has(url.href)) {
        continue;
      }
      const style = url.pathname.endsWith(".css");
      if (
        !style &&
        !url.pathname.endsWith(".js") &&
        !url.pathname.endsWith(".mjs")
      ) {
        continue;
      }
      const link = page.createElement("link");
      link.rel = style ? "preload" : "modulepreload";
      if (style) {
        link.as = "style";
      }
      link.crossOrigin = "";
      link.href = url.href;
      page.head.append(link);
      seen.add(url.href);
    }
  }
  return manifest;
};

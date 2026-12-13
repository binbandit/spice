import { PRELOAD_MANIFEST } from "@/brand";

export type PreloadGroups = Readonly<Record<string, readonly string[]>>;

/** The parts of Vite's output bundle used to follow static dependencies. */
interface Chunk {
  readonly type: "chunk";
  readonly name: string;
  readonly fileName: string;
  readonly facadeModuleId: string | null;
  readonly imports: readonly string[];
  readonly viteMetadata?: { readonly importedCss: ReadonlySet<string> };
}
type Bundle = Readonly<Record<string, Chunk | { readonly type: "asset" }>>;
interface Emitter {
  readonly emitFile: (asset: {
    type: "asset";
    fileName: string;
    source: string;
  }) => string;
}

const filesFor = (entries: readonly string[], bundle: Bundle): string[] => {
  const paths = entries.map((entry) => entry.replace(/^\.?\//u, ""));
  const files = new Set<string>();
  const visit = (file: string) => {
    const chunk = bundle[file];
    if (chunk?.type !== "chunk" || files.has(file)) {
      return;
    }
    files.add(file);
    for (const css of chunk.viteMetadata?.importedCss ?? []) {
      files.add(css);
    }
    for (const dependency of chunk.imports) {
      visit(dependency);
    }
  };
  for (const chunk of Object.values(bundle)) {
    if (chunk.type !== "chunk") {
      continue;
    }
    const path = chunk.facadeModuleId?.replaceAll("\\", "/");
    if (
      entries.includes(chunk.name) ||
      paths.some((entry) => path === entry || path?.endsWith(`/${entry}`))
    ) {
      visit(chunk.fileName);
    }
  }
  return [...files].toSorted();
};

export const emitPreloadGroups = (groups: PreloadGroups) =>
  function generateBundle(
    this: Emitter,
    _options: unknown,
    bundle: Bundle
  ): void {
    const manifest = Object.fromEntries(
      Object.entries(groups).map(([name, entries]) => [
        name,
        filesFor(entries, bundle),
      ])
    );
    this.emitFile({
      type: "asset",
      fileName: PRELOAD_MANIFEST,
      source: JSON.stringify(manifest),
    });
  };

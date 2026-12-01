// Builds the oracle: a loadable copy of the original Dune runtime, rewritten from the installed app at test time.
//
// Nothing here copies Anysphere code into the repo. The rewritten files land in `dune/.oracle-cache/` (gitignored)
// and are rebuilt whenever the source bundle changes. Rewrites, all anchored on exact strings so a different build
// fails loudly instead of loading something half-patched:
//   1. startup-shared chunk: point its static imports at the app's runtime and at our patched document chunk, hand the
//      bundled React modules over to the repo's React (one React instance for the binding and @testing-library), and
//      append one `export { ... }` naming the internal store/RPC functions the conformance suite drives.
//   2. document chunk: drop its top-level boot statements (they would import and boot the whole app).
//   3. electron-main/dune-devtools.cjs: stub `require("electron")` and expose `serveEdge` and its RPC helpers.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = path.resolve(import.meta.dir, "../..");

export const defaultBundlePath = path.join(
  repoRoot,
  "../Grok Build.app/Contents/Resources/app/molten/dist/renderer/assets/startup-shared-BXJ3Jgzh.js"
);
export const cacheDir = path.join(repoRoot, ".oracle-cache");

// The global the rewritten chunk reads its React modules from. original.ts fills it before importing the chunk.
export const hostGlobal = "__duneOracleHost";

// Internal bindings of the startup-shared chunk, each proven by an anchor that must appear exactly once.
const chunkExports = [
  {
    anchor: "function mt(e,t={}){let n=t.name??`unnamed`",
    as: "createStore",
    local: "mt",
  },
  { anchor: "function Ke(e){return He.batch(e)}", as: "batch", local: "Ke" },
  {
    anchor: "function Yv(e){let t=new wTe(e)",
    as: "createDerivedStore",
    local: "Yv",
  },
  {
    anchor: "pTe=class extends Error{constructor({derived:e,written:t})",
    as: "DerivedWriteError",
    local: "pTe",
  },
  {
    anchor: "function $v(e){let t=new ct(TTe",
    as: "createResourceStore",
    local: "$v",
  },
  {
    anchor:
      "Xv=class extends Error{failure;constructor(e,t=e.code,n){super(t,n),this.name=`ClassifiedFailure`",
    as: "ClassifiedFailure",
    local: "Xv",
  },
  {
    anchor: "function Zv(e){switch(e.status){case`ready`:return e.value",
    as: "valueOf",
    local: "Zv",
  },
  {
    anchor: "function yn(e){return new mn(new dn(e),[],0,0,0)}",
    as: "storeFamily",
    local: "yn",
  },
  {
    anchor: "function wn(e,t,n){let r=xn(e,`memberOf`)",
    as: "memberOf",
    local: "wn",
  },
  {
    anchor: "function vn(e,t){if(e instanceof mn)return e.text(t)",
    as: "familyText",
    local: "vn",
  },
  {
    anchor: "function Ws(e){let t=Object.freeze({kind:`store`",
    as: "declareStore",
    local: "Ws",
  },
  {
    anchor: "function Ys(e,t,n={}){let{measures:r}=n",
    as: "createStores",
    local: "Ys",
  },
  {
    anchor:
      "Hs=class extends Error{constructor(e){super(e),this.name=`StoreGraphError`",
    as: "StoreGraphError",
    local: "Hs",
  },
  { anchor: "pte=t({Dune:()=>Gl", as: "duneNamespace", local: "pte" },
  { anchor: "function KDe(e,t,n={}){", as: "bridgeEdge", local: "KDe" },
  {
    anchor: `Dy=class extends Error{code;detail;constructor(e){super(\`\${e.code}: \${e.detail}\`),this.name=\`EdgeCallFailure\``,
    as: "EdgeCallFailure",
    local: "Dy",
  },
  {
    anchor: "function xy(){return fy(`Uint8Array`",
    as: "rpcBytes",
    local: "xy",
  },
] as const;

// CommonJS wrappers of the bundled React packages; each body is swapped for a read of the host global.
const reactSwaps = [
  { find: "{t.exports=w()}", module: "react" },
  { find: "{t.exports=Mee()}", module: "jsxRuntime" },
  { find: "n(),t.exports=Yme()", module: "reactDom" },
  { find: "n(),t.exports=J6n()", module: "reactDomClient" },
] as const;

// Names in electron-main/dune-devtools.cjs (unminified, original names) that the suite drives.
const serveExports = [
  "serveEdge",
  "declareRpcEdge",
  "rpcMethod",
  "rpcNullableMethod",
  "rpcType",
  "rpcString",
  "rpcNumber",
  "rpcBoolean",
  "rpcLiteral",
  "rpcOptional",
  "rpcNullable",
  "rpcUnion",
  "rpcArray",
  "rpcObject",
  "rpcRecord",
  "rpcUnknown",
  "methodChannel",
  "eventChannel",
  "probeChannel",
] as const;

const runtimeImport = /from"\.\/(?<file>rolldown-runtime-[\w-]+\.js)"/gu;
const documentImport = /from"\.\/(?<file>document-[\w-]+\.js)"/gu;
const factoryCall = /t\.exports=\w+\(\)/u;

export interface OracleFiles {
  readonly chunk: string;
  readonly serve: string;
}

const assertOnce = (source: string, find: string, label: string): number => {
  const at = source.indexOf(find);
  if (at === -1 || source.includes(find, at + 1)) {
    throw new Error(
      `oracle rewrite "${label}": expected exactly one "${find}"`
    );
  }
  return at;
};

const replaceOnce = (
  source: string,
  find: string,
  replacement: string,
  label: string
): string => {
  const at = assertOnce(source, find, label);
  return source.slice(0, at) + replacement + source.slice(at + find.length);
};

/** The one import of `pattern` in `source`: its full text and the imported file name. */
const singleImport = (source: string, pattern: RegExp, label: string) => {
  const matches = [...source.matchAll(pattern)];
  const [first] = matches;
  const file = first?.groups?.file;
  if (matches.length !== 1 || first === undefined || file === undefined) {
    throw new Error(
      `oracle rewrite "${label}": expected exactly one import matching ${pattern}`
    );
  }
  return { file, text: first[0] };
};

const rewriteChunk = (source: string, assetsDir: string): string => {
  const runtime = singleImport(source, runtimeImport, "runtime import");
  const runtimeUrl = pathToFileURL(path.join(assetsDir, runtime.file)).href;
  let out = replaceOnce(
    source,
    runtime.text,
    `from${JSON.stringify(runtimeUrl)}`,
    "runtime import"
  );
  out = replaceOnce(
    out,
    singleImport(out, documentImport, "document import").text,
    'from"./document.js"',
    "document"
  );
  for (const swap of reactSwaps) {
    const swapped = swap.find.replace(
      factoryCall,
      `t.exports=globalThis.${hostGlobal}.${swap.module}`
    );
    out = replaceOnce(out, swap.find, swapped, swap.module);
  }
  for (const entry of chunkExports) {
    assertOnce(out, entry.anchor, entry.as);
  }
  const names = chunkExports
    .map((entry) => `${entry.local} as duneOracle_${entry.as}`)
    .join(",");
  return `${out}\nexport{${names}};\n`;
};

const rewriteDocument = (source: string): string => {
  const start = assertOnce(
    source,
    "var Z=window.moltenBootSurfaceCss;",
    "document boot statements"
  );
  const end = source.lastIndexOf("export{");
  if (end < start) {
    throw new Error(
      'oracle rewrite "document": no export statement after the boot statements'
    );
  }
  return source.slice(0, start) + source.slice(end);
};

const rewriteServe = (source: string): string => {
  const stubbed = source.replaceAll('require("electron")', "({})");
  for (const name of serveExports) {
    if (!stubbed.includes(`\nfunction ${name}(`)) {
      throw new Error(
        `oracle rewrite "serve": ${name} is not a top-level function`
      );
    }
  }
  return `${stubbed}\nmodule.exports.duneOracle = { ${serveExports.join(", ")} };\n`;
};

const fingerprint = (...contents: readonly string[]): string => {
  const hash = createHash("sha256");
  for (const content of contents) {
    hash.update(content);
  }
  return hash.digest("hex").slice(0, 16);
};

/** Rewrites the installed app's Dune into `.oracle-cache/<fingerprint>/` (once per bundle) and returns the paths. */
export const prepareOracle = (
  bundlePath = process.env.DUNE_ORACLE_BUNDLE ?? defaultBundlePath
): OracleFiles => {
  if (!existsSync(bundlePath)) {
    throw new Error(
      `oracle bundle not found at ${bundlePath}; set DUNE_ORACLE_BUNDLE to the installed startup-shared chunk`
    );
  }
  const assetsDir = path.dirname(bundlePath);
  const chunkSource = readFileSync(bundlePath, "utf-8");
  const documentSource = readFileSync(
    path.join(
      assetsDir,
      singleImport(chunkSource, documentImport, "document import").file
    ),
    "utf-8"
  );
  const serveSource = readFileSync(
    path.resolve(assetsDir, "../../electron-main/dune-devtools.cjs"),
    "utf-8"
  );

  const outDir = path.join(
    cacheDir,
    fingerprint(bundlePath, chunkSource, documentSource, serveSource)
  );
  const files = {
    chunk: path.join(outDir, "startup-shared.js"),
    serve: path.join(outDir, "serve.cjs"),
  };
  if (existsSync(files.chunk) && existsSync(files.serve)) {
    return files;
  }
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    path.join(outDir, "document.js"),
    rewriteDocument(documentSource)
  );
  writeFileSync(files.serve, rewriteServe(serveSource));
  writeFileSync(files.chunk, rewriteChunk(chunkSource, assetsDir));
  return files;
};

if (import.meta.main) {
  const files = prepareOracle();
  process.stdout.write(`oracle ready: ${files.chunk}\n`);
}

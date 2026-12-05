// Builds the oracle: a loadable copy of the original Dune runtime, rewritten from the installed app at test time.
//
// Nothing here copies Anysphere code into the repo. The rewritten files land in `dune/.oracle-cache/` (gitignored)
// and are rebuilt whenever the source bundle changes. Rewrites, all anchored on exact strings so a different build
// fails loudly instead of loading something half-patched:
//   1. startup-shared chunk: point its static imports at the app's runtime and at our patched document chunk, hand the
//      bundled React modules over to the repo's React (one React instance for the binding and @testing-library), and
//      append one `export { ... }` naming the internal store/RPC functions the conformance suite drives. Its lazy
//      import of the render-trace session module points at the cache's copy (4).
//   2. document chunk: drop its top-level boot statements (they would import and boot the whole app) and export the
//      scheduling policies it defines.
//   3. electron-main/dune-devtools.cjs: stub `require("electron")` and expose `serveEdge`, its RPC helpers, the deep-link
//      declarations and the scheduling clock and boundary policy.
//   4. render-trace session and collector chunks, which the startup-shared chunk imports lazily when a session record
//      is on globalThis: their imports point at the rewritten chunks so the lazy import resolves inside the cache.
//   5. Two slices that ship only inside process bundles we must not run: the deep-link intake (electron-main/host.cjs)
//      and the serial policy (engine/engine.cjs). Each is cut between anchors and wrapped as a CommonJS module.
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
  {
    anchor: "function oe(e){return re.get(e)??null}",
    as: "locationText",
    local: "oe",
  },
  { anchor: "function ae(e,t){if(e===t)return!0", as: "sameLink", local: "ae" },
  {
    anchor: "function Mr(e,t){if(typeof t!=`string`)return Or(`not-a-string`)",
    as: "parseLocation",
    local: "Mr",
  },
  {
    anchor:
      "Qi=class extends Error{constructor(e){super(e),this.name=`CatalogValidationError`",
    as: "CatalogValidationError",
    local: "Qi",
  },
] as const;

// CommonJS wrappers of the bundled React packages; each body is swapped for a read of the host global.
const reactSwaps = [
  { find: "{t.exports=w()}", module: "react" },
  { find: "{t.exports=Mee()}", module: "jsxRuntime" },
  { find: "n(),t.exports=Yme()", module: "reactDom" },
  { find: "n(),t.exports=J6n()", module: "reactDomClient" },
] as const;

// Internal bindings of the document chunk (the scheduling module), exported the same way as the chunk's.
const documentExports = [
  {
    anchor:
      "function v(e){M(e.name);let t=e.clock??u,n=e.boundary===`microtask`",
    as: "createTaskBoundaryPolicy",
    local: "v",
  },
  { anchor: "l=2147483647,u={now:()=>Date.now()", as: "realClock", local: "u" },
  {
    anchor:
      "var e=Object.freeze({dispose(){}});function t(t,n){if(t===void 0)return e;",
    as: "onAbort",
    local: "t",
  },
  {
    anchor: "function n(e,n,r){return new Promise((i,a)=>{",
    as: "raceAbort",
    local: "n",
  },
  {
    anchor: "function y(e){M(e.name),N(e.timeoutMs,`timeoutMs`)",
    as: "createDeadlinePolicy",
    local: "y",
  },
  {
    anchor: `h=class extends Error{constructor(e){super(\`Deadline exceeded for \${e}\`)`,
    as: "DeadlineExceededError",
    local: "h",
  },
  {
    anchor: "function b(e){M(e.name);let t=e.mode===`until-signal`",
    as: "createRetryPolicy",
    local: "b",
  },
  {
    anchor: "g=class extends Error{constructor(e,t,n){super(`Retry exhausted",
    as: "RetryExhaustedError",
    local: "g",
  },
  {
    anchor: "function x(e){M(e.name),N(e.delayMs,`delayMs`)",
    as: "createDebouncePolicy",
    local: "x",
  },
  {
    anchor: "function S(e){M(e.name),N(e.idleMs,`idleMs`)",
    as: "createIdlePolicy",
    local: "S",
  },
  {
    anchor: "function C(e){M(e.name),N(e.ttlMs,`ttlMs`)",
    as: "createTtlPolicy",
    local: "C",
  },
  {
    anchor: "function V(e){return ee({...e,report:e.report??B})}",
    as: "createFramePolicy",
    local: "V",
  },
  {
    anchor: "function de(e){return ae({...e,report:e.report??B})}",
    as: "createCadencePolicy",
    local: "de",
  },
  {
    anchor: "function o(){let e=new Set,t=`focused`,n=()=>{let e=r();",
    as: "createDocumentActivity",
    local: "o",
  },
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
  "declareDeepLinkSurface",
  "deepLinkRoute",
  "routeString",
  "routeOptional",
] as const;
const serveClasses = [
  "DeepLinkDeclarationError",
  "DeepLinkBuildError",
] as const;

// Slices cut from process bundles, each between a start anchor (kept) and an end anchor (dropped).
const intakeSlice = {
  // electron-main/host.cjs: `var dE=16,gO=2e3;function qf(...)` up to the end of `function cE(...)`, the intake.
  end: "hasPendingActivation:()=>o.length>0}}",
  start: "dE=16,gO=2e3;function qf(",
} as const;
const serialSlices = [
  // engine/engine.cjs: the name check, the lane queue and the serial policy itself.
  { end: "}));function", start: "tEs=/^[a-z0-9]+([-.][a-z0-9]+)*$/" },
  { end: "function Ak(r,e){", start: "function Iw(r){" },
  { end: "var nEs,A_r=", start: "function sEs(){" },
] as const;

const runtimeImport = /from"\.\/(?<file>rolldown-runtime-[\w-]+\.js)"/gu;
const documentImport = /from"\.\/(?<file>document-[\w-]+\.js)"/gu;
const chunkImport = /from"\.\/(?<file>startup-shared-[\w-]+\.js)"/gu;
const collectorImport = /from"\.\/(?<file>collector-[\w-]+\.js)"/gu;
// The lazy import of the render-trace session module, the one of the chunk's session imports that composes tracing.
const sessionImport =
  /import\(`\.\/(?<file>session-[\w-]+\.js)`\)(?=;return\{composeSessionRenderTracing:)/gu;
const factoryCall = /t\.exports=\w+\(\)/u;

export interface OracleFiles {
  readonly chunk: string;
  readonly document: string;
  readonly session: string;
  readonly collector: string;
  readonly serve: string;
  readonly intake: string;
  readonly serial: string;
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

/** The text from `start` (kept) to the first `end` after it (dropped); both must be unique. */
const slice = (
  source: string,
  start: string,
  end: string,
  label: string
): string => {
  const from = assertOnce(source, start, label);
  const to = source.indexOf(end, from + start.length);
  if (to === -1) {
    throw new Error(`oracle slice "${label}": no "${end}" after "${start}"`);
  }
  return source.slice(from, end === intakeSlice.end ? to + end.length : to);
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

const exportList = (
  entries: readonly { readonly local: string; readonly as: string }[]
): string =>
  entries.map((entry) => `${entry.local} as duneOracle_${entry.as}`).join(",");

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
  out = replaceOnce(
    out,
    singleImport(out, sessionImport, "session import").text,
    "import(`./session.js`)",
    "session"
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
  return `${out}\nexport{${exportList(chunkExports)}};\n`;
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
  for (const entry of documentExports) {
    assertOnce(source, entry.anchor, entry.as);
  }
  return `${source.slice(0, start)}${source.slice(end)}\nexport{${exportList(documentExports)}};\n`;
};

/** The render-trace session module: its collector import points at the rewritten collector. */
const rewriteSession = (source: string): string =>
  replaceOnce(
    source,
    singleImport(source, collectorImport, "collector import").text,
    'from"./collector.js"',
    "collector"
  );

/** The render-trace collector: its imports point at the rewritten document and startup-shared chunks. */
const rewriteCollector = (source: string): string => {
  const out = replaceOnce(
    source,
    singleImport(source, documentImport, "collector document import").text,
    'from"./document.js"',
    "collector document"
  );
  return replaceOnce(
    out,
    singleImport(out, chunkImport, "collector chunk import").text,
    'from"./startup-shared.js"',
    "collector chunk"
  );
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
  for (const name of serveClasses) {
    assertOnce(stubbed, `\nvar ${name} = class extends Error {`, name);
  }
  const names = [...serveExports, ...serveClasses].join(", ");
  return `${stubbed}\nmodule.exports.duneOracle = { ${names} };\n`;
};

// The intake reads the host bundle's real clock as `xe`; the wrapper hands one in.
const sliceIntake = (source: string): string =>
  `"use strict";\nmodule.exports = (xe) => {\nvar ${slice(source, intakeSlice.start, intakeSlice.end, "intake")}\nreturn { createDeepLinkIntake: cE };\n};\n`;

const sliceSerial = (source: string): string => {
  const [pattern, assertName, policy] = serialSlices.map((entry, index) =>
    slice(source, entry.start, entry.end, `serial ${index}`)
  );
  return `"use strict";\nconst ${pattern};\nconst nEs = Symbol("unkeyed-lane");\n${assertName}\n${policy}\nmodule.exports = { createSerialPolicy: wy };\n`;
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
  const distDir = path.resolve(assetsDir, "../..");
  const chunkSource = readFileSync(bundlePath, "utf-8");
  const documentSource = readFileSync(
    path.join(
      assetsDir,
      singleImport(chunkSource, documentImport, "document import").file
    ),
    "utf-8"
  );
  const sessionSource = readFileSync(
    path.join(
      assetsDir,
      singleImport(chunkSource, sessionImport, "session import").file
    ),
    "utf-8"
  );
  const collectorSource = readFileSync(
    path.join(
      assetsDir,
      singleImport(sessionSource, collectorImport, "collector import").file
    ),
    "utf-8"
  );
  const serveSource = readFileSync(
    path.join(distDir, "electron-main/dune-devtools.cjs"),
    "utf-8"
  );
  const hostSource = readFileSync(
    path.join(distDir, "electron-main/host.cjs"),
    "utf-8"
  );
  const engineSource = readFileSync(
    path.join(distDir, "engine/engine.cjs"),
    "utf-8"
  );

  const outDir = path.join(
    cacheDir,
    fingerprint(
      // This script's own text, so a change to the rewrites makes a fresh cache.
      readFileSync(import.meta.filename, "utf-8"),
      bundlePath,
      chunkSource,
      documentSource,
      sessionSource,
      collectorSource,
      serveSource,
      hostSource,
      engineSource
    )
  );
  const files: OracleFiles = {
    chunk: path.join(outDir, "startup-shared.js"),
    collector: path.join(outDir, "collector.js"),
    document: path.join(outDir, "document.js"),
    intake: path.join(outDir, "intake.cjs"),
    serial: path.join(outDir, "serial.cjs"),
    serve: path.join(outDir, "serve.cjs"),
    session: path.join(outDir, "session.js"),
  };
  if (Object.values(files).every((file) => existsSync(file))) {
    return files;
  }
  mkdirSync(outDir, { recursive: true });
  writeFileSync(files.document, rewriteDocument(documentSource));
  writeFileSync(files.session, rewriteSession(sessionSource));
  writeFileSync(files.collector, rewriteCollector(collectorSource));
  writeFileSync(files.serve, rewriteServe(serveSource));
  writeFileSync(files.intake, sliceIntake(hostSource));
  writeFileSync(files.serial, sliceSerial(engineSource));
  writeFileSync(files.chunk, rewriteChunk(chunkSource, assetsDir));
  return files;
};

if (import.meta.main) {
  const files = prepareOracle();
  process.stdout.write(`oracle ready: ${path.dirname(files.chunk)}\n`);
}

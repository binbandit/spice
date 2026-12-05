// Adapts the original Dune, loaded from the installed Grok Build app, to `Implementation`.
// prepareOracle() rewrites the app's chunks into dune/.oracle-cache/ (see conformance/scripts/prepare-oracle.ts);
// this module hands the repo's React to the rewritten chunk and maps its exports onto the spec's names.
import { createRequire } from "node:module";

import type { ComponentType } from "react";

import type { DeepLinksApi } from "@/impl/deep-link-types";
import type { NavigationApi, RenderTraceEvent } from "@/impl/navigation-types";
import type { SchedulingApi, SchedulingClock } from "@/impl/scheduling-types";
import type { CoreApi, Implementation, ReactApi, RpcApi } from "@/impl/types";

import { hostGlobal, prepareOracle } from "../../scripts/prepare-oracle";

const require = createRequire(import.meta.url);

type ChunkNavigation =
  | "sameLink"
  | "locationText"
  | "parseLocation"
  | "CatalogValidationError";
// The original names its namespace component and app factory after Dune; our contract says Spice.
interface OriginalNamed {
  readonly Dune: NavigationApi["Spice"];
  readonly createDuneApp: NavigationApi["createSpiceApp"];
}
type Namespace = ReactApi &
  Pick<CoreApi, "contentEquals"> &
  Omit<NavigationApi, ChunkNavigation | "Spice" | "createSpiceApp"> &
  OriginalNamed;
type OracleChunk = Pick<
  CoreApi,
  | "createStore"
  | "batch"
  | "createDerivedStore"
  | "DerivedWriteError"
  | "createResourceStore"
  | "ClassifiedFailure"
  | "valueOf"
  | "storeFamily"
  | "memberOf"
  | "familyText"
  | "declareStore"
  | "createStores"
  | "StoreGraphError"
> &
  Pick<RpcApi, "bridgeEdge" | "EdgeCallFailure" | "rpcBytes"> &
  Pick<NavigationApi, ChunkNavigation> & { readonly duneNamespace: Namespace };
type OracleDocument = Omit<SchedulingApi, "createSerialPolicy">;
type OracleServe = Omit<RpcApi, "bridgeEdge" | "EdgeCallFailure" | "rpcBytes"> &
  Omit<DeepLinksApi, "createDeepLinkIntake">;
type IntakeFactory = (
  clock: SchedulingClock
) => Pick<DeepLinksApi, "createDeepLinkIntake">;

const chunkNames = [
  "createStore",
  "batch",
  "createDerivedStore",
  "DerivedWriteError",
  "createResourceStore",
  "ClassifiedFailure",
  "valueOf",
  "storeFamily",
  "memberOf",
  "familyText",
  "declareStore",
  "createStores",
  "StoreGraphError",
  "bridgeEdge",
  "EdgeCallFailure",
  "rpcBytes",
  "locationText",
  "sameLink",
  "parseLocation",
  "CatalogValidationError",
  "duneNamespace",
] as const satisfies readonly (keyof OracleChunk)[];
const documentNames = [
  "createTaskBoundaryPolicy",
  "realClock",
  "onAbort",
  "raceAbort",
  "createDeadlinePolicy",
  "DeadlineExceededError",
  "createRetryPolicy",
  "RetryExhaustedError",
  "createDebouncePolicy",
  "createIdlePolicy",
  "createTtlPolicy",
  "createFramePolicy",
  "createCadencePolicy",
  "createDocumentActivity",
] as const satisfies readonly (keyof OracleDocument)[];

const ignore = () => {
  // the contract keeps no timings
};
/**
 * The original's tracing sink: the runtime calls these hooks from its view and layout `<Profiler>`s, loading-view
 * effects and boot measure. The adapter keeps the facts the contract normalizes and ignores the timings.
 */
const originalRenderTracing = (
  listener: (event: RenderTraceEvent) => void
) => ({
  attachMeasures: ignore,
  attachNavigation: ignore,
  noteBoot: (boot: { readonly presentedMs: number | null }) => {
    if (boot.presentedMs !== null) {
      listener({ kind: "first-presented" });
    }
  },
  noteBoundaryCommit: ignore,
  noteBoundaryDismiss: (boundary: string) =>
    listener({ boundary, kind: "view-dismissed" }),
  noteBoundaryPostCommit: ignore,
  noteBoundaryRender: (boundary: string) =>
    listener({ boundary, kind: "render" }),
  noteFallbackHidden: (boundary: string) =>
    listener({ boundary, kind: "fallback-dismissed" }),
  noteFallbackInserted: ignore,
  noteFallbackShown: (boundary: string, entrypoint: string) =>
    listener({ boundary, entrypoint, kind: "fallback-shown" }),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Collects the `duneOracle_<name>` exports a rewritten module appended, failing on any gap. */
const readExports = (
  module: unknown,
  names: readonly string[],
  label: string
): Record<string, unknown> => {
  if (!isRecord(module)) {
    throw new TypeError(`oracle ${label} did not load as a module`);
  }
  const picked: Record<string, unknown> = {};
  for (const name of names) {
    const value = module[`duneOracle_${name}`];
    if (value === undefined) {
      throw new TypeError(`oracle ${label} is missing ${name}`);
    }
    picked[name] = value;
  }
  return picked;
};

/** What a rewritten CommonJS module exports, or one named export of it. */
const readCommonJs = (
  module: unknown,
  label: string,
  key?: string
): unknown => {
  const exported =
    key === undefined || !isRecord(module) ? module : module[key];
  if (!isRecord(exported) && typeof exported !== "function") {
    throw new TypeError(`oracle ${label} is missing its exports`);
  }
  return exported;
};

export const loadOriginal = async (): Promise<Implementation> => {
  const files = prepareOracle();
  // The chunk's React wrappers read these instead of its bundled production React.
  Object.assign(globalThis, {
    [hostGlobal]: {
      jsxRuntime: require("react/jsx-runtime"),
      react: require("react"),
      reactDom: require("react-dom"),
      reactDomClient: require("react-dom/client"),
    },
  });
  const chunk = readExports(
    await import(files.chunk),
    chunkNames,
    "chunk"
  ) as unknown as OracleChunk;
  const scheduling = readExports(
    await import(files.document),
    documentNames,
    "document"
  ) as unknown as OracleDocument;
  const serve = readCommonJs(
    require(files.serve),
    "serve bundle",
    "duneOracle"
  ) as OracleServe;
  const intake = (
    readCommonJs(require(files.intake), "intake") as IntakeFactory
  )(scheduling.realClock);
  const serial = readCommonJs(require(files.serial), "serial policy") as Pick<
    SchedulingApi,
    "createSerialPolicy"
  >;
  const namespace = chunk.duneNamespace;

  return {
    brand: {
      devtoolsHook: "__DUNE_DEVTOOLS_HOOK__",
      edgeFramePrefix: "dune-edge",
      name: "Dune",
      rpcPrefix: "dune-rpc",
      schemaVendor: "dune",
      slowFramePrefix: "dune.slow-frame:",
      renderTraceSession: "dune.render-trace.session",
      viewTransitionPrefix: "dune",
    },
    core: {
      ClassifiedFailure: chunk.ClassifiedFailure,
      DerivedWriteError: chunk.DerivedWriteError,
      StoreGraphError: chunk.StoreGraphError,
      batch: chunk.batch,
      contentEquals: namespace.contentEquals,
      createDerivedStore: chunk.createDerivedStore,
      createResourceStore: chunk.createResourceStore,
      createStore: chunk.createStore,
      createStores: chunk.createStores,
      declareStore: chunk.declareStore,
      familyText: chunk.familyText,
      memberOf: chunk.memberOf,
      storeFamily: chunk.storeFamily,
      valueOf: chunk.valueOf,
    },
    deepLinks: {
      DeepLinkBuildError: serve.DeepLinkBuildError,
      DeepLinkDeclarationError: serve.DeepLinkDeclarationError,
      createDeepLinkIntake: intake.createDeepLinkIntake,
      declareDeepLinkSurface: serve.declareDeepLinkSurface,
      deepLinkRoute: serve.deepLinkRoute,
      routeOptional: serve.routeOptional,
      routeString: serve.routeString,
    },
    name: "original",
    navigation: {
      CatalogValidationError: chunk.CatalogValidationError,
      Spice: namespace.Dune,
      EntrypointBoundary: namespace.EntrypointBoundary,
      HISTORY_CODEC_VERSION: namespace.HISTORY_CODEC_VERSION,
      HomeAndIndexError: namespace.HomeAndIndexError,
      Link: namespace.Link,
      MAX_REDIRECT_HOPS: namespace.MAX_REDIRECT_HOPS,
      RedirectLimitError: namespace.RedirectLimitError,
      SlotNotDeclaredError: namespace.SlotNotDeclaredError,
      TILESET_CODEC_VERSION: namespace.TILESET_CODEC_VERSION,
      available: namespace.available,
      buildCatalogFromModules: namespace.buildCatalogFromModules,
      createSpiceApp: namespace.createDuneApp,
      // The original keeps the card's lazy view.tsx on the catalog entry: `view.load()` resolves with the module.
      loadTranscriptCard: async (card) => {
        const { view } = card as unknown as {
          readonly view: {
            readonly load: () => Promise<{ readonly default: ComponentType }>;
          };
        };
        const module = await view.load();
        return module.default;
      },
      traceRenders: originalRenderTracing,
      createNavigationRuntime: namespace.createNavigationRuntime,
      declareSurfaces: namespace.declareSurfaces,
      decodeHistory: namespace.decodeHistory,
      defineEntrypoint: namespace.defineEntrypoint,
      defineTranscriptCard: namespace.defineTranscriptCard,
      encodeHistory: namespace.encodeHistory,
      encodeTileSet: namespace.encodeTileSet,
      evaluateEntrypointAvailability: namespace.evaluateEntrypointAvailability,
      external: namespace.external,
      focusedTileTab: namespace.focusedTileTab,
      handled: namespace.handled,
      hidden: namespace.hidden,
      listTilePanes: namespace.listTilePanes,
      locationText: chunk.locationText,
      parseLocation: chunk.parseLocation,
      parseTileSet: namespace.parseTileSet,
      redirect: namespace.redirect,
      retained: namespace.retained,
      sameLink: chunk.sameLink,
      unavailable: namespace.unavailable,
      useAppNavigation: namespace.useAppNavigation,
      useLeaveGuard: namespace.useLeaveGuard,
      useMountedTiles: namespace.useMountedTiles,
      useNavigationActions: namespace.useNavigationActions,
      useNavigationRuntime: namespace.useNavigationRuntime,
      workspaceIsHome: namespace.workspaceIsHome,
    },
    react: {
      StoresProvider: namespace.StoresProvider,
      StoresProviderMissingError: namespace.StoresProviderMissingError,
      useCommittedCallback: namespace.useCommittedCallback,
      useExternalCoupling: namespace.useExternalCoupling,
      useMemberValue: namespace.useMemberValue,
      useRenderCommitted: namespace.useRenderCommitted,
      useStoreHandle: namespace.useStoreHandle,
      useStoreValue: namespace.useStoreValue,
      useVisibleCoupling: namespace.useVisibleCoupling,
    },
    rpc: {
      EdgeCallFailure: chunk.EdgeCallFailure,
      bridgeEdge: chunk.bridgeEdge,
      declareRpcEdge: serve.declareRpcEdge,
      eventChannel: serve.eventChannel,
      methodChannel: serve.methodChannel,
      probeChannel: serve.probeChannel,
      rpcArray: serve.rpcArray,
      rpcBoolean: serve.rpcBoolean,
      rpcBytes: chunk.rpcBytes,
      rpcLiteral: serve.rpcLiteral,
      rpcMethod: serve.rpcMethod,
      rpcNullable: serve.rpcNullable,
      rpcNullableMethod: serve.rpcNullableMethod,
      rpcNumber: serve.rpcNumber,
      rpcObject: serve.rpcObject,
      rpcOptional: serve.rpcOptional,
      rpcRecord: serve.rpcRecord,
      rpcString: serve.rpcString,
      rpcType: serve.rpcType,
      rpcUnion: serve.rpcUnion,
      rpcUnknown: serve.rpcUnknown,
      serveEdge: serve.serveEdge,
    },
    scheduling: {
      ...scheduling,
      createSerialPolicy: serial.createSerialPolicy,
    },
  };
};

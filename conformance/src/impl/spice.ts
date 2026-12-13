import * as core from "@usespice/core";
import type { RenderEvent } from "@usespice/core";
import * as deepLinks from "@usespice/deep-links";
import * as navigation from "@usespice/navigation";
import * as tracing from "@usespice/navigation/tracing";
import * as react from "@usespice/react";
import * as rpc from "@usespice/rpc";
import * as scheduling from "@usespice/scheduling";

import type { NavigationApi, RenderTraceEvent } from "@/impl/navigation-types";
import type { CoreApi, Implementation, ReactApi, RpcApi } from "@/impl/types";

// Spice packages mapped onto the API the conformance suite drives; every member relates structurally, no casts.

const coreApi: CoreApi = {
  ClassifiedFailure: core.ClassifiedFailure,
  DerivedWriteError: core.DerivedWriteError,
  StoreGraphError: core.StoreGraphError,
  batch: core.batch,
  contentEquals: core.contentEquals,
  createDerivedStore: core.createDerivedStore,
  createResourceStore: core.createResourceStore,
  createStore: core.createStore,
  createStores: core.createStores,
  declareStore: core.declareStore,
  familyText: core.familyText,
  memberOf: core.memberOf,
  storeFamily: core.storeFamily,
  valueOf: core.valueOf,
};

/** Maps a render event onto the suite's shape: the boundary (and, for a shown fallback, its entrypoint). */
const traceEventOf = (event: RenderEvent): RenderTraceEvent => {
  switch (event.kind) {
    case "first-presented": {
      return { kind: event.kind };
    }
    case "fallback-shown": {
      return {
        boundary: event.boundary,
        entrypoint: event.entrypoint ?? "home",
        kind: event.kind,
      };
    }
    default: {
      return { boundary: event.boundary, kind: event.kind };
    }
  }
};

const reactApi: ReactApi = {
  StoresProvider: react.StoresProvider,
  StoresProviderMissingError: react.StoresProviderMissingError,
  useCommittedCallback: react.useCommittedCallback,
  useExternalCoupling: react.useExternalCoupling,
  useKeyedCoupling: react.useKeyedCoupling,
  useMemberSnapshot: react.useMemberSnapshot,
  useMemberValue: react.useMemberValue,
  useRenderCommitted: react.useRenderCommitted,
  useStoreHandle: react.useStoreHandle,
  useStoreValue: react.useStoreValue,
  useVisibleCoupling: react.useVisibleCoupling,
  useVisibleKeyedCoupling: react.useVisibleKeyedCoupling,
};

const rpcApi: RpcApi = {
  EdgeCallFailure: rpc.EdgeCallFailure,
  bridgeEdge: rpc.bridgeEdge,
  declareRpcEdge: rpc.declareRpcEdge,
  eventChannel: rpc.eventChannel,
  methodChannel: rpc.methodChannel,
  probeChannel: rpc.probeChannel,
  rpcArray: rpc.rpcArray,
  rpcBoolean: rpc.rpcBoolean,
  rpcBytes: rpc.rpcBytes,
  rpcLiteral: rpc.rpcLiteral,
  rpcMethod: rpc.rpcMethod,
  rpcNullable: rpc.rpcNullable,
  rpcNullableMethod: rpc.rpcNullableMethod,
  rpcNumber: rpc.rpcNumber,
  rpcObject: rpc.rpcObject,
  rpcOptional: rpc.rpcOptional,
  rpcRecord: rpc.rpcRecord,
  rpcString: rpc.rpcString,
  rpcType: rpc.rpcType,
  rpcUnion: rpc.rpcUnion,
  rpcUnknown: rpc.rpcUnknown,
  serveEdge: rpc.serveEdge,
};

const navigationApi: NavigationApi = {
  CatalogValidationError: navigation.CatalogValidationError,
  EntrypointBoundary: navigation.EntrypointBoundary,
  HISTORY_CODEC_VERSION: navigation.HISTORY_CODEC_VERSION,
  HomeAndIndexError: navigation.HomeAndIndexError,
  Link: navigation.Link,
  MAX_REDIRECT_HOPS: navigation.MAX_REDIRECT_HOPS,
  RedirectLimitError: navigation.RedirectLimitError,
  RedirectTargetFailedError: navigation.RedirectTargetFailedError,
  RedirectTargetUnavailableError: navigation.RedirectTargetUnavailableError,
  RetargetDeclinedError: navigation.RetargetDeclinedError,
  SlotNotDeclaredError: navigation.SlotNotDeclaredError,
  Spice: navigation.Spice,
  TILESET_CODEC_VERSION: navigation.TILESET_CODEC_VERSION,
  available: navigation.available,
  buildCatalogFromModules: navigation.buildCatalogFromModules,
  createNavigationRuntime: navigation.createNavigationRuntime,
  createRpcMeasureTap: tracing.createRpcMeasureTap,
  createSpiceApp: navigation.createSpiceApp,
  createTileTraceSink: tracing.createTileTraceSink,
  declareSurfaces: navigation.declareSurfaces,
  decodeHistory: navigation.decodeHistory,
  defineEntrypoint: navigation.defineEntrypoint,
  defineTranscriptCard: navigation.defineTranscriptCard,
  encodeHistory: navigation.encodeHistory,
  encodeTileSet: navigation.encodeTileSet,
  evaluateEntrypointAvailability: navigation.evaluateEntrypointAvailability,
  external: navigation.external,
  focusedTileTab: navigation.focusedTileTab,
  handled: navigation.handled,
  hidden: navigation.hidden,
  installRenderTraceHookStub: tracing.installRenderTraceHookStub,
  listTilePanes: navigation.listTilePanes,
  loadTranscriptCard: navigation.loadTranscriptCard,
  locationText: navigation.locationText,
  parseLocation: navigation.parseLocation,
  parseTileSet: navigation.parseTileSet,
  redirect: navigation.redirect,
  renderTraceHookStubKey: tracing.RENDER_TRACE_HOOK_STUB_KEY,
  retained: navigation.retained,
  sameLink: navigation.sameLink,
  traceRenders: (listener) => ({
    record: (event: RenderEvent) => listener(traceEventOf(event)),
  }),
  unavailable: navigation.unavailable,
  useAppNavigation: navigation.useAppNavigation,
  useLeaveGuard: navigation.useLeaveGuard,
  useMountedTiles: navigation.useMountedTiles,
  useNavigationActions: navigation.useNavigationActions,
  useNavigationRuntime: navigation.useNavigationRuntime,
  workspaceIsHome: navigation.workspaceIsHome,
};

export const loadSpice = (): Promise<Implementation> =>
  Promise.resolve({
    brand: {
      devtoolsHook: core.DEVTOOLS_HOOK_GLOBAL,
      edgeFramePrefix: rpc.EDGE_FRAME_SOURCE,
      name: navigation.PRODUCT,
      renderTraceSession: tracing.RENDER_TRACE_SESSION_KEY,
      rpcPrefix: rpc.CHANNEL_PREFIX,
      schemaVendor: rpc.SCHEMA_VENDOR,
      slowFramePrefix: scheduling.SLOW_FRAME_PREFIX,
      viewTransitionPrefix: navigation.VIEW_TRANSITION_PREFIX,
    },
    core: coreApi,
    deepLinks: {
      DeepLinkBuildError: deepLinks.DeepLinkBuildError,
      DeepLinkDeclarationError: deepLinks.DeepLinkDeclarationError,
      createDeepLinkIntake: deepLinks.createDeepLinkIntake,
      declareDeepLinkSurface: deepLinks.declareDeepLinkSurface,
      deepLinkRoute: deepLinks.deepLinkRoute,
      routeOptional: deepLinks.routeOptional,
      routeString: deepLinks.routeString,
    },
    name: "spice",
    navigation: navigationApi,
    react: reactApi,
    rpc: rpcApi,
    scheduling: {
      DeadlineExceededError: scheduling.DeadlineExceededError,
      RetryExhaustedError: scheduling.RetryExhaustedError,
      createCadencePolicy: scheduling.createCadencePolicy,
      createDeadlinePolicy: scheduling.createDeadlinePolicy,
      createDebouncePolicy: scheduling.createDebouncePolicy,
      createDocumentActivity: scheduling.createDocumentActivity,
      createFramePolicy: scheduling.createFramePolicy,
      createIdlePolicy: scheduling.createIdlePolicy,
      createRetryPolicy: scheduling.createRetryPolicy,
      createSerialPolicy: scheduling.createSerialPolicy,
      createTaskBoundaryPolicy: scheduling.createTaskBoundaryPolicy,
      createTtlPolicy: scheduling.createTtlPolicy,
      createVideoFramePolicy: scheduling.createVideoFramePolicy,
      onAbort: scheduling.onAbort,
      raceAbort: scheduling.raceAbort,
      realClock: scheduling.realClock,
    },
  });

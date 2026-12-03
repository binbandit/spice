import * as core from "@dune/core";
import * as react from "@dune/react";
import * as rpc from "@dune/rpc";

import type { CoreApi, Implementation, ReactApi, RpcApi } from "@/impl/types";

// types.ts and our packages declare the same API separately. Core lines up with it exactly. The generic hooks and
// the RPC builders carry phantom brands (unique symbols: NoArgs, event and reply markers) and conditional types
// (SourceValue, EdgeClient) that TypeScript relates by declaration, so two copies never unify; our own types are
// also stricter in places (useMemberValue's key is the family's key type, rpcOptional outputs T | undefined).
// Those members are asserted one by one below; their behavior is what the suite verifies.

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

const reactApi: ReactApi = {
  StoresProvider: react.StoresProvider,
  StoresProviderMissingError: react.StoresProviderMissingError,
  useCommittedCallback: react.useCommittedCallback,
  useExternalCoupling: react.useExternalCoupling,
  useMemberValue: react.useMemberValue as unknown as ReactApi["useMemberValue"],
  useRenderCommitted: react.useRenderCommitted,
  useStoreHandle: react.useStoreHandle,
  useStoreValue: react.useStoreValue as unknown as ReactApi["useStoreValue"],
  useVisibleCoupling: react.useVisibleCoupling,
};

const rpcApi: RpcApi = {
  EdgeCallFailure: rpc.EdgeCallFailure,
  bridgeEdge: rpc.bridgeEdge as unknown as RpcApi["bridgeEdge"],
  declareRpcEdge: rpc.declareRpcEdge as unknown as RpcApi["declareRpcEdge"],
  eventChannel: rpc.eventChannel,
  methodChannel: rpc.methodChannel,
  probeChannel: rpc.probeChannel,
  rpcArray: rpc.rpcArray,
  rpcBoolean: rpc.rpcBoolean,
  rpcBytes: rpc.rpcBytes,
  rpcLiteral: rpc.rpcLiteral,
  rpcMethod: rpc.rpcMethod as unknown as RpcApi["rpcMethod"],
  rpcNullable: rpc.rpcNullable,
  rpcNullableMethod:
    rpc.rpcNullableMethod as unknown as RpcApi["rpcNullableMethod"],
  rpcNumber: rpc.rpcNumber,
  rpcObject: rpc.rpcObject as unknown as RpcApi["rpcObject"],
  rpcOptional: rpc.rpcOptional as unknown as RpcApi["rpcOptional"],
  rpcRecord: rpc.rpcRecord,
  rpcString: rpc.rpcString,
  rpcType: rpc.rpcType as unknown as RpcApi["rpcType"],
  rpcUnion: rpc.rpcUnion,
  rpcUnknown: rpc.rpcUnknown,
  serveEdge: rpc.serveEdge as unknown as RpcApi["serveEdge"],
};

export const loadOurs = (): Promise<Implementation> =>
  Promise.resolve({
    // The view-transition prefix moves to @dune/navigation's brand module when that package lands.
    brand: {
      devtoolsHook: core.DEVTOOLS_HOOK_GLOBAL,
      edgeFramePrefix: rpc.EDGE_FRAME_SOURCE,
      rpcPrefix: rpc.CHANNEL_PREFIX,
      viewTransitionPrefix: core.BRAND,
    },
    core: coreApi,
    name: "ours",
    react: reactApi,
    rpc: rpcApi,
  });

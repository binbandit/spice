// Adapts the original Dune, loaded from the installed Grok Build app, to `Implementation`.
// prepareOracle() rewrites the app's chunks into dune/.oracle-cache/ (see conformance/scripts/prepare-oracle.ts);
// this module hands the repo's React to the rewritten chunk and maps its exports onto the spec's names.
import { createRequire } from "node:module";

import type { CoreApi, Implementation, ReactApi, RpcApi } from "@/impl/types";

import { hostGlobal, prepareOracle } from "../../scripts/prepare-oracle";

const require = createRequire(import.meta.url);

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
  Pick<RpcApi, "bridgeEdge" | "EdgeCallFailure" | "rpcBytes"> & {
    readonly duneNamespace: ReactApi & Pick<CoreApi, "contentEquals">;
  };
type OracleServe = Omit<RpcApi, "bridgeEdge" | "EdgeCallFailure" | "rpcBytes">;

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
  "duneNamespace",
] as const satisfies readonly (keyof OracleChunk)[];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

// The rewritten chunk exports each internal as `duneOracle_<name>`; collect them, failing on any gap.
const readChunk = (module: unknown): OracleChunk => {
  if (!isRecord(module)) {
    throw new TypeError("oracle chunk did not load as a module");
  }
  const picked: Record<string, unknown> = {};
  for (const name of chunkNames) {
    const value = module[`duneOracle_${name}`];
    if (value === undefined) {
      throw new TypeError(`oracle chunk is missing ${name}`);
    }
    picked[name] = value;
  }
  return picked as unknown as OracleChunk;
};

const readServe = (module: unknown): OracleServe => {
  const exported = isRecord(module) ? module.duneOracle : undefined;
  if (!isRecord(exported) || typeof exported.serveEdge !== "function") {
    throw new TypeError("oracle serve bundle is missing serveEdge");
  }
  return exported as unknown as OracleServe;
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
  const chunk = readChunk(await import(files.chunk));
  const serve = readServe(require(files.serve));
  const namespace = chunk.duneNamespace;

  return {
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
    name: "original",
    react: {
      StoresProvider: namespace.StoresProvider,
      StoresProviderMissingError: namespace.StoresProviderMissingError,
      useMemberValue: namespace.useMemberValue,
      useStoreHandle: namespace.useStoreHandle,
      useStoreValue: namespace.useStoreValue,
      useCommittedCallback: namespace.useCommittedCallback,
      useExternalCoupling: namespace.useExternalCoupling,
      useRenderCommitted: namespace.useRenderCommitted,
      useVisibleCoupling: namespace.useVisibleCoupling,
    },
    rpc: {
      ...serve,
      EdgeCallFailure: chunk.EdgeCallFailure,
      bridgeEdge: chunk.bridgeEdge,
      rpcBytes: chunk.rpcBytes,
    },
  };
};

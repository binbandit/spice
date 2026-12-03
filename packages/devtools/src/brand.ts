// Every brand string this package uses, so renaming the library is a change here only.

/** The global `@dune/core` reads the devtools hook from. */
export const hookGlobal = "__DUNE_DEVTOOLS_HOOK__";
/** Marks our hook object, so a second install finds the first hub. */
export const hubSymbolKey = "dune.devtools.hub";
/** The key of a tagged node in an encoded value. */
export const valueTagKey = "~dune";
/** The default BroadcastChannel name, and the envelope field that marks our messages on shared ports. */
export const channelName = "dune-devtools";
export const envelopeField = "duneDevtools";
/** Where the Vite plugin tells the page how to reach the agent bridge. */
export const bridgeGlobal = "__DUNE_DEVTOOLS_BRIDGE__";
/** CLI name, discovery directory name, and the agent protocol's hello. */
export const cliName = "dune-devtools";
export const stateDirName = "dune-devtools";
export const agentHello = "dune-devtools-agent";
export const bridgeHello = "dune-devtools";
export const gapEvent = "dune-devtools:gap";
/** Stack frames from the core package, skipped when finding where a store was declared. */
export const coreFramePattern =
  /declareStore|\/packages\/core\/|@dune\/core|node_modules\/@dune\//u;
/** Name shown on the overlay launcher and the panel header. */
export const productName = "Dune";

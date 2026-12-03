// Every brand string this package uses, so renaming the library is a change here only.

/** The global `@orni/core` reads the devtools hook from. */
export const hookGlobal = "__ORNI_DEVTOOLS_HOOK__";
/** Marks our hook object, so a second install finds the first hub. */
export const hubSymbolKey = "orni.devtools.hub";
/** The key of a tagged node in an encoded value. */
export const valueTagKey = "~orni";
/** The default BroadcastChannel name, and the envelope field that marks our messages on shared ports. */
export const channelName = "orni-devtools";
export const envelopeField = "orniDevtools";
/** Where the Vite plugin tells the page how to reach the agent bridge. */
export const bridgeGlobal = "__ORNI_DEVTOOLS_BRIDGE__";
/** CLI name, discovery directory name, and the agent protocol's hello. */
export const cliName = "orni-devtools";
export const stateDirName = "orni-devtools";
export const agentHello = "orni-devtools-agent";
export const bridgeHello = "orni-devtools";
export const gapEvent = "orni-devtools:gap";
/** Stack frames from the core package, skipped when finding where a store was declared. */
export const coreFramePattern =
  /declareStore|\/packages\/core\/|@orni\/core|node_modules\/@orni\//u;
/** Name shown on the overlay launcher and the panel header. */
export const productName = "Orni";

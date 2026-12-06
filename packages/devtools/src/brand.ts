// Every brand string this package uses, so renaming the library is a change here only.

/** The global `@usespice/core` reads the devtools hook from. */
export const hookGlobal = "__SPICE_DEVTOOLS_HOOK__";
/** Marks our hook object, so a second install finds the first hub. */
export const hubSymbolKey = "spice.devtools.hub";
/** The key of a tagged node in an encoded value. */
export const valueTagKey = "~spice";
/** The default BroadcastChannel name, and the envelope field that marks our messages on shared ports. */
export const channelName = "spice-devtools";
export const envelopeField = "spiceDevtools";
/** Where the Vite plugin tells the page how to reach the agent bridge. */
export const bridgeGlobal = "__SPICE_DEVTOOLS_BRIDGE__";
/** CLI name, discovery directory name, and the agent protocol's hello. */
export const cliName = "spice-devtools";
export const stateDirName = "spice-devtools";
export const agentHello = "spice-devtools-agent";
export const bridgeHello = "spice-devtools";
export const gapEvent = "spice-devtools:gap";
/** Stack frames from the core package, skipped when finding where a store was declared. */
export const coreFramePattern =
  /declareStore|\/packages\/core\/|@usespice\/core|node_modules\/@usespice\//u;
/** Name shown on the overlay launcher and the panel header. */
export const productName = "Spice";
/** The custom property on `<html>` that holds the open drawer's height, so an app can keep its layout clear of it. */
export const drawerInsetProperty = "--spice-devtools-inset-bottom";

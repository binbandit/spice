export const EDGE_TRANSPORT_FAILED = "edge/transport-failed";
export const EDGE_HANDLER_FAILED = "edge/handler-failed";
export const EDGE_UNKNOWN_METHOD = "edge/unknown-method";
export const EDGE_UNTRUSTED_SENDER = "edge/untrusted-sender";
export const EDGE_INVALID_ARGS = "edge/invalid-args";
export const EDGE_VALIDATOR_FAILED = "edge/validator-failed";

/** The failure codes the edge machinery itself produces; handlers add their own through `fail(code, detail)`. */
export type EdgeFailureCode =
  | typeof EDGE_TRANSPORT_FAILED
  | typeof EDGE_HANDLER_FAILED
  | typeof EDGE_UNKNOWN_METHOD
  | typeof EDGE_UNTRUSTED_SENDER
  | typeof EDGE_INVALID_ARGS
  | typeof EDGE_VALIDATOR_FAILED;

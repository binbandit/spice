// A transport-agnostic, bidirectional message pipe between a collector and a panel or bridge.
import type { Unsubscribe } from "@usespice/core";

/**
 * Sends `Out` and receives whatever arrives. Inbound messages are `unknown`: the receiver validates them, since
 * page-level transports (postMessage, BroadcastChannel) carry other code's traffic too.
 */
export interface DevtoolsChannel<Out> {
  readonly send: (message: Out) => void;
  readonly listen: (listener: (message: unknown) => void) => Unsubscribe;
  readonly close: () => void;
}

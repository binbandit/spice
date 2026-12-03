import type { Envelope } from "@/envelope";

export type Unsubscribe = () => void;

/** The client half of a transport (an `ipcRenderer`, a MessagePort, a Tauri bridge). */
export interface ClientTransport {
  readonly invoke: (channel: string, payload: unknown) => Promise<unknown>;
  readonly on: (
    channel: string,
    listener: (payload: unknown) => void
  ) => Unsubscribe;
}

/** The server half: one handler per channel, plus broadcasts for events. */
export interface ServerTransport<Sender> {
  readonly handle: (
    channel: string,
    run: (sender: Sender, payload: unknown) => Promise<Envelope<unknown>>
  ) => void;
  readonly removeHandler: (channel: string) => void;
  readonly broadcast: (channel: string, payload: unknown) => void;
}

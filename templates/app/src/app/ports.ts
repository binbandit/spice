// The capabilities every store's `create` receives as `ports`: edge clients for the backend, plus browser
// APIs. Built once at boot, and registered with @usespice/core so stores see them typed without annotations.
import type { EdgeClient } from "@usespice/rpc";
import { bridgeEdge } from "@usespice/rpc";
import { connectPort } from "@usespice/transport-message-port";

import { notesEdge } from "@/edges/notes";

export interface AppPorts {
  readonly notes: EdgeClient<typeof notesEdge>;
  readonly storage: Pick<Storage, "getItem" | "setItem">;
}

declare module "@usespice/core" {
  interface Register {
    ports: AppPorts;
  }
}

export const createPorts = (): AppPorts => {
  // `new URL` needs a relative path for Vite to bundle the worker; the one place `../` is right.
  const worker = new Worker(new URL("../backend/worker.ts", import.meta.url), {
    name: "backend",
    type: "module",
  });
  // One transport per worker; every edge the worker serves shares it.
  const backendTransport = connectPort(worker);
  return {
    notes: bridgeEdge(notesEdge, backendTransport),
    storage: localStorage,
  };
};

// Test wiring: the real notes service over the in-memory transport, and the app's real stores on top.
import { createStores } from "@usespice/core";
import { bridgeEdge } from "@usespice/rpc";
import { createMemoryTransport } from "@usespice/transport-memory";

import { declarations } from "@/app/stores";
import { serveNotes } from "@/backend/notes";
import type { Note } from "@/edges/notes";
import { notesEdge } from "@/edges/notes";

export const memoryBackend = (initial?: readonly Note[]) => {
  const memory = createMemoryTransport<"test">();
  serveNotes(memory.server, initial);
  return bridgeEdge(notesEdge, memory.connect("test"));
};

export const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
};

export const memoryStores = (initial?: readonly Note[]) =>
  createStores(declarations, {
    notes: memoryBackend(initial),
    storage: memoryStorage(),
  });

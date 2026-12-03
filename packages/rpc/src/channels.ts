import { CHANNEL_PREFIX } from "@/brand";

// Channel grammar: one channel per method, one per event, and one probe per edge.
export const methodChannel = (edge: string, method: string): string =>
  `${CHANNEL_PREFIX}:${edge}:m:${method}`;

export const eventChannel = (edge: string, event: string): string =>
  `${CHANNEL_PREFIX}:${edge}:e:${event}`;

export const probeChannel = (edge: string): string =>
  `${CHANNEL_PREFIX}:${edge}:probe`;

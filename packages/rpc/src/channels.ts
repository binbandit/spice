// Channel grammar: one channel per method, one per event, and one probe per edge.
export const methodChannel = (edge: string, method: string): string =>
  `dune-rpc:${edge}:m:${method}`;

export const eventChannel = (edge: string, event: string): string =>
  `dune-rpc:${edge}:e:${event}`;

export const probeChannel = (edge: string): string => `dune-rpc:${edge}:probe`;

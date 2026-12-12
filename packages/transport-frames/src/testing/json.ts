/**
 * A value as it comes out of a JSON link (Tauri IPC): undefined fields vanish, NaN becomes null. This is
 * deliberately not `structuredClone`, which would keep both.
 */
export const throughJson = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value));

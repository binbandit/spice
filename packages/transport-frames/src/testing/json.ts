/**
 * A value as it comes out of a JSON link (Tauri IPC): undefined fields vanish, NaN becomes null. This is
 * deliberately not `structuredClone`, which would keep both.
 */
export const throughJson = (value: unknown): unknown =>
  // oxlint-disable-next-line unicorn/prefer-structured-clone
  JSON.parse(JSON.stringify(value));

/** Every reply crosses the transport in one of these; a failure carries a code and a human detail. */
export type Envelope<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly failure: { readonly code: string; readonly detail: string };
    };

export const failed = (
  code: string,
  detail: string
): Extract<Envelope<never>, { readonly ok: false }> => ({
  failure: { code, detail },
  ok: false,
});

export const isEnvelope = (value: unknown): value is Envelope<unknown> => {
  if (typeof value !== "object" || value === null || !("ok" in value)) {
    return false;
  }
  if (value.ok === true) {
    return true;
  }
  return (
    value.ok === false &&
    "failure" in value &&
    typeof value.failure === "object" &&
    value.failure !== null &&
    "code" in value.failure &&
    typeof value.failure.code === "string" &&
    "detail" in value.failure &&
    typeof value.failure.detail === "string"
  );
};

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

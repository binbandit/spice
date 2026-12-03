/** Where an entrypoint failed: its loader or `resolve` (`preload`), its view (`render`), its policy, its chunk. */
export interface EntrypointError {
  readonly entrypointId: string;
  readonly surface: string;
  readonly phase: "preload" | "render" | "availability" | "chunk_load";
  readonly source?: "loader" | "resolve";
  readonly error: unknown;
}

export type ReportEntrypointError = (error: EntrypointError) => void;

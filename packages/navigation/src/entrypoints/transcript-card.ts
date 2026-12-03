export interface TranscriptCardOptions {
  readonly placeholderHeight: number;
  readonly frame?: "timeline" | "message";
  readonly icon?: unknown;
}

export interface TranscriptCardDeclaration extends TranscriptCardOptions {
  readonly kind: "transcript-card";
}

const cards = new WeakSet<object>();

/** Declares a transcript card body: `<feature>/cards/<entryKind>/<entryType>/card.ts` beside a lazy `view.tsx`. */
export const defineTranscriptCard = (
  options: TranscriptCardOptions
): TranscriptCardDeclaration => {
  const declaration = Object.freeze({
    ...options,
    kind: "transcript-card" as const,
  });
  cards.add(declaration);
  return declaration;
};

export const isTranscriptCard = (
  value: unknown
): value is TranscriptCardDeclaration =>
  typeof value === "object" && value !== null && cards.has(value);

/**
 * What a resource is doing. The ticket names the current generation of work: a step that supersedes bumps it,
 * and an operation whose ticket is no longer current must drop its result.
 */
export type Phase =
  | { readonly kind: "idle"; readonly ticket: number }
  | {
      readonly kind: "reading";
      readonly ticket: number;
      readonly controller: AbortController;
      /** Every caller that asks for a read while this one runs shares it. */
      readonly done: Promise<undefined>;
      /** Invalidations coalesce on this read and are discarded if it is superseded. */
      invalidated: boolean;
    }
  | { readonly kind: "writing"; readonly ticket: number }
  | { readonly kind: "disposed"; readonly ticket: number };

export type Step =
  /** A read starts under the current ticket (it can run alongside a write, which still wins). */
  | {
      readonly kind: "read";
      readonly controller: AbortController;
      readonly done: Promise<undefined>;
    }
  /** A write starts and supersedes whatever runs. */
  | { readonly kind: "write" }
  /** Whatever runs is dropped: refresh, expire, ingest, reset, or a write landing. */
  | { readonly kind: "supersede" }
  /** The operation that entered `phase` settled; frees the phase if it still holds it. */
  | { readonly kind: "finish"; readonly phase: Phase }
  | { readonly kind: "dispose" };

/** The one transition function: every phase change goes through here. Nothing leaves `disposed`. */
export const advance = (phase: Phase, step: Step): Phase => {
  if (phase.kind === "disposed") {
    return phase;
  }
  switch (step.kind) {
    case "read": {
      return {
        controller: step.controller,
        done: step.done,
        invalidated: false,
        kind: "reading",
        ticket: phase.ticket,
      };
    }
    case "write": {
      return { kind: "writing", ticket: phase.ticket + 1 };
    }
    case "supersede": {
      return { kind: "idle", ticket: phase.ticket + 1 };
    }
    case "finish": {
      return phase === step.phase
        ? { kind: "idle", ticket: phase.ticket }
        : phase;
    }
    default: {
      return { kind: "disposed", ticket: phase.ticket + 1 };
    }
  }
};

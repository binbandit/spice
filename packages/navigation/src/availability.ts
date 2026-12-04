import type { Link } from "@/links/link";

export type Availability =
  | { readonly kind: "available" }
  | { readonly kind: "hidden" }
  | { readonly kind: "retained"; readonly reason: string }
  | { readonly kind: "unavailable"; readonly reason: string };

export type AvailabilityPolicy<Facts> = (
  facts: Facts,
  link: Link
) => Availability;

const availableOutcome: Availability = Object.freeze({ kind: "available" });
const hiddenOutcome: Availability = Object.freeze({ kind: "hidden" });

/** Openable and advertised. */
export const available = (): Availability => availableOutcome;
/** Openable, but not advertised in app menus. */
export const hidden = (): Availability => hiddenOutcome;
/** Not openable anew; a link already committed stays. */
export const retained = (reason: string): Availability =>
  Object.freeze({ kind: "retained", reason });
/** Not openable; a committed link closes when facts make it so. */
export const unavailable = (reason: string): Availability =>
  Object.freeze({ kind: "unavailable", reason });

export const isOpenable = (availability: Availability): boolean =>
  availability.kind === "available" || availability.kind === "hidden";

/**
 * Evaluates the policies along an entrypoint's path (outermost first). A policy that throws is reported through
 * `onError` and counts as `unavailable("policy-error")`.
 */
export const evaluateEntrypointAvailability = <Facts>(
  policies: readonly {
    readonly id: string;
    readonly availability: AvailabilityPolicy<Facts>;
  }[],
  facts: Facts,
  onError: (id: string, error: unknown) => void,
  link: Link
): Availability => {
  let strongest: Availability = availableOutcome;
  for (const policy of policies) {
    let outcome: Availability;
    try {
      outcome = policy.availability(facts, link);
    } catch (error) {
      onError(policy.id, error);
      outcome = unavailable("policy-error");
    }
    if (outcome.kind === "unavailable") {
      return outcome;
    }
    // Severity: unavailable wins at once; the deepest retained reason beats hidden, and hidden beats available.
    if (
      outcome.kind === "retained" ||
      (outcome.kind === "hidden" && strongest.kind === "available")
    ) {
      strongest = outcome;
    }
  }
  return strongest;
};

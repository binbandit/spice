import type { ReadableStore } from "@usespice/core";

import { evaluateEntrypointAvailability, unavailable } from "@/availability";
import type { Availability, AvailabilityPolicy } from "@/availability";
import type { Catalog } from "@/catalog/catalog";
import { recordById } from "@/catalog/records";
import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import type { ReportEntrypointError } from "@/runtime/errors";

const unknownEntrypoint = unavailable("unknown-entrypoint");

/**
 * Availability of links under the current facts. Policies are pure functions of (facts, link), so results are
 * memoized per facts value; that also reports a throwing policy once per facts value instead of on every check.
 */
export class AvailabilityGate {
  readonly #catalog: Catalog;
  readonly #facts: ReadableStore<unknown>;
  readonly #report: ReportEntrypointError;
  #memoFor: unknown;
  #memo = new Map<string, Availability>();

  constructor(
    catalog: Catalog,
    facts: ReadableStore<unknown>,
    report: ReportEntrypointError
  ) {
    this.#catalog = catalog;
    this.#facts = facts;
    this.#report = report;
    this.#memoFor = facts.get();
  }

  of(link: Link): Availability {
    const facts = this.#facts.get();
    if (!Object.is(facts, this.#memoFor)) {
      this.#memoFor = facts;
      this.#memo = new Map();
    }
    const text = locationText(link);
    const known = text === null ? undefined : this.#memo.get(text);
    if (known !== undefined) {
      return known;
    }
    const availability = this.#evaluate(facts, link);
    if (text !== null) {
      this.#memo.set(text, availability);
    }
    return availability;
  }

  #evaluate(facts: unknown, link: Link): Availability {
    const { entrypointsById } = this.#catalog;
    const entry = Object.hasOwn(entrypointsById, link.entrypointId)
      ? entrypointsById[link.entrypointId]
      : undefined;
    if (entry === undefined || entry.surface !== link.surface) {
      return unknownEntrypoint;
    }
    // The fold runs outermost first, so a feature-level policy gates every screen under it.
    const policies = entry.path.flatMap(
      (
        id
      ): readonly {
        readonly id: string;
        readonly availability: AvailabilityPolicy<unknown>;
      }[] => {
        const policy = recordById(this.#catalog, id)?.shape.availability;
        return policy === undefined ? [] : [{ availability: policy, id }];
      }
    );
    return evaluateEntrypointAvailability(
      policies,
      facts,
      (id, error) =>
        this.#report({
          entrypointId: id,
          error,
          phase: "availability",
          surface: link.surface,
        }),
      link
    );
  }
}

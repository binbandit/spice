// Render events an app reports, checked by shape and copied field by field: targets are only shape-checked when
// they register, so this keeps anything the protocol does not name off the channel.
import type { RenderEvent, RenderSubject } from "@usespice/core";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const budgetOf = (value: unknown): number | null =>
  isFiniteNumber(value) ? value : null;

const isPhase = (
  value: unknown
): value is "mount" | "update" | "nested-update" =>
  value === "mount" || value === "update" || value === "nested-update";

const isTextOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

const subjectOf = (value: Record<string, unknown>): RenderSubject | null => {
  const { boundary, budgetId, entrypoint, link, slot } = value;
  return typeof boundary === "string" &&
    isTextOrNull(entrypoint) &&
    typeof budgetId === "string" &&
    typeof slot === "string" &&
    isTextOrNull(link)
    ? { boundary, budgetId, entrypoint, link, slot }
    : null;
};

/** Narrows one reported event to the protocol's shape, or null for anything else. */
export const asRenderEvent = (value: unknown): RenderEvent | null => {
  if (!isRecord(value)) {
    return null;
  }
  const subject = subjectOf(value);
  if (subject === null) {
    return null;
  }
  const { atMs, id } = value;
  switch (value.kind) {
    case "render": {
      const { actualMs, baseMs, phase, startMs } = value;
      return isPhase(phase) &&
        isFiniteNumber(startMs) &&
        isFiniteNumber(actualMs) &&
        isFiniteNumber(baseMs)
        ? {
            ...subject,
            actualMs,
            baseMs,
            budgetMs: budgetOf(value.budgetMs),
            kind: "render",
            overBudget: value.overBudget === true,
            phase,
            startMs,
          }
        : null;
    }
    case "fallback-shown": {
      return isFiniteNumber(id) && isFiniteNumber(atMs)
        ? { ...subject, atMs, id, kind: "fallback-shown" }
        : null;
    }
    case "fallback-dismissed": {
      const { durationMs } = value;
      return isFiniteNumber(id) &&
        isFiniteNumber(atMs) &&
        isFiniteNumber(durationMs)
        ? {
            ...subject,
            atMs,
            budgetMs: budgetOf(value.budgetMs),
            durationMs,
            id,
            kind: "fallback-dismissed",
            overBudget: value.overBudget === true,
          }
        : null;
    }
    case "first-presented": {
      const { startMs } = value;
      return isFiniteNumber(startMs) && isFiniteNumber(atMs)
        ? { ...subject, atMs, kind: "first-presented", startMs }
        : null;
    }
    case "view-dismissed": {
      return isFiniteNumber(atMs)
        ? { ...subject, atMs, kind: "view-dismissed" }
        : null;
    }
    default: {
      return null;
    }
  }
};

/** An app's budgets, keeping only finite numbers. */
export const budgetsOf = (
  budgets: Readonly<Record<string, number>>
): Readonly<Record<string, number>> =>
  Object.fromEntries(
    Object.entries(budgets).filter(([, ms]) => isFiniteNumber(ms))
  );

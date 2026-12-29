import { BRAND } from "@/brand";

/** The state key under which a browser entry records its spot. */
const SPOT = `${BRAND}.entry`;

/**
 * Where a browser entry is. The entries of one run were written one after another, so their positions tell how far
 * apart they are; the way to another run is not known. An entry keeps its spot in its own state, so a reload does
 * not lose it.
 */
export interface Spot {
  readonly run: string;
  readonly position: number;
}

export const newRun = (): Spot => ({
  position: 0,
  run: Math.random().toString(36).slice(2),
});

export const sameSpot = (a: Spot, b: Spot): boolean =>
  a.run === b.run && a.position === b.position;

/** The history state that records `spot`. */
export const stateAt = ({ position, run }: Spot) => ({
  [SPOT]: { position, run },
});

/** The spot recorded in a history state; null when the entry was not written by the adapter. */
export const spotIn = (state: unknown): Spot | null => {
  if (typeof state !== "object" || state === null) {
    return null;
  }
  const spot: unknown = Reflect.get(state, SPOT);
  return typeof spot === "object" &&
    spot !== null &&
    "run" in spot &&
    typeof spot.run === "string" &&
    "position" in spot &&
    typeof spot.position === "number"
    ? { position: spot.position, run: spot.run }
    : null;
};

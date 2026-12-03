// A count of effective writes to Orni's own stores. A derived store whose whole upstream is Orni stores and that
// was validated at the current count cannot be stale, so it skips re-validating its dependencies.
let writes = 0;

export const recordWrite = (): void => {
  writes += 1;
};

export const writeEpoch = (): number => writes;

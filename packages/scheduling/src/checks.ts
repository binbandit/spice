const POLICY_NAME = /^[a-z0-9]+(?:[-.][a-z0-9]+)*$/u;

/** Policy names are lowercase segments joined by "-" or ".", like the store boundaries `store.notify`. */
export const checkPolicyName = (name: string): void => {
  if (!POLICY_NAME.test(name)) {
    throw new TypeError(
      `name must be lowercase segments joined by "-" or ".", got ${JSON.stringify(name)}`
    );
  }
};

export const checkDuration = (value: number, label: string): void => {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite non-negative number`);
  }
};

export const checkCount = (
  value: number | undefined,
  label: string
): number => {
  if (
    value === undefined ||
    !Number.isInteger(value) ||
    value < 1 ||
    value >= Number.MAX_SAFE_INTEGER
  ) {
    throw new RangeError(
      `${label} must be a positive integer below Number.MAX_SAFE_INTEGER`
    );
  }
  return value;
};

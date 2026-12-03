/** "1 store", "3 stores": every noun the panel counts takes a plain "s". */
export const count = (amount: number, noun: string): string =>
  `${amount} ${noun}${amount === 1 ? "" : "s"}`;

/** "12 stores", or "3 of 12 stores" when a filter hides some. */
export const countShown = (shown: number, total: number, noun: string) =>
  shown === total ? count(total, noun) : `${shown} of ${count(total, noun)}`;

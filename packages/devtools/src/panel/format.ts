/** A duration for a table cell: microseconds under 1ms, then fewer decimals as it grows. */
export const formatMs = (ms: number): string => {
  if (ms < 1) {
    return `${(ms * 1000).toFixed(0)}µs`;
  }
  if (ms < 10) {
    return `${ms.toFixed(2)}ms`;
  }
  return ms < 100 ? `${ms.toFixed(1)}ms` : `${ms.toFixed(0)}ms`;
};

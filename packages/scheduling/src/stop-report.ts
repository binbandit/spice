/** Why a policy that ends on its own stopped; `errorClass` is the cause's Error name, else its `typeof`. */
export interface StopReport {
  readonly policyName: string;
  readonly reason: string;
  readonly errorClass: string;
}

export const stopReportOf = (
  policyName: string,
  reason: string,
  cause: unknown
): StopReport => ({
  errorClass: cause instanceof Error ? cause.name : typeof cause,
  policyName,
  reason,
});

/** The default report: one console warning, which names no message, so nothing private leaks into logs. */
export const warnStopped = (report: StopReport): void => {
  // oxlint-disable-next-line no-console -- the default for policies whose owner passed no `report`
  console.warn(
    `[scheduling] ${report.policyName} stopped: ${report.reason} (${report.errorClass})`
  );
};

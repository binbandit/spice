export class LeaveGuardOutsideViewError extends Error {
  override readonly name = "LeaveGuardOutsideViewError";

  constructor() {
    super("useLeaveGuard must be called inside an entrypoint view or a tile");
  }
}

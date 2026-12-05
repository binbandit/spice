import { SpiceAppIdNotStampedError } from "@/app-id-not-stamped-error";
import { stampedAppId, stampedTelemetry } from "@/brand";

/** Whether this build sends telemetry: stamped from the app config (`telemetry`, default true); false unstamped. */
export const telemetryEnabled = (): boolean => stampedTelemetry() === true;

/**
 * The app id this build was stamped with (the OTLP service name, among others). Throws
 * `SpiceAppIdNotStampedError` when the build carries none, which includes every `telemetry: false` app.
 */
export const appId = (): string => {
  const id = stampedAppId();
  if (id === undefined) {
    throw new SpiceAppIdNotStampedError();
  }
  return id;
};

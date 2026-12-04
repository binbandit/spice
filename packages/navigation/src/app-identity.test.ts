// Reading the stamped identity: bundlers replace the define identifiers, which tests stand in for with globals.
import { afterEach, expect, test } from "bun:test";

import { SpiceAppIdNotStampedError } from "@/app-id-not-stamped-error";
import { appId, telemetryEnabled } from "@/app-identity";
import { APP_ID_DEFINE, TELEMETRY_DEFINE } from "@/brand";

afterEach(() => {
  Reflect.deleteProperty(globalThis, APP_ID_DEFINE);
  Reflect.deleteProperty(globalThis, TELEMETRY_DEFINE);
});

test("an unstamped build has telemetry off and no id", () => {
  expect(telemetryEnabled()).toBe(false);
  expect(() => appId()).toThrow(SpiceAppIdNotStampedError);
});

test("a stamped build reads its id and flag", () => {
  Object.assign(globalThis, {
    [APP_ID_DEFINE]: "notes",
    [TELEMETRY_DEFINE]: true,
  });
  expect(telemetryEnabled()).toBe(true);
  expect(appId()).toBe("notes");
});

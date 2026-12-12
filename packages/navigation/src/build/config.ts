import { access } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { APP_ID_DEFINE, CONFIG_FILE, TELEMETRY_DEFINE } from "@/brand";
import { SpiceConfigError } from "@/build/config-error";

/** What `<brand>.config.mjs` default-exports. */
export interface SpiceConfig {
  readonly app: { readonly id: string };
  /** Whether the app sends telemetry (render traces with its id as the service name). Default true. */
  readonly telemetry?: boolean;
}

// A package-name-like slug: a generated app starts with its package name as its id.
const APP_ID = /^[a-z0-9][a-z0-9._-]*$/u;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** Reads a config module's default export, refusing anything but an app id slug and an optional boolean. */
const configOf = (file: string, exported: unknown): SpiceConfig => {
  const config =
    isRecord(exported) && "default" in exported ? exported.default : undefined;
  if (!isRecord(config) || !isRecord(config.app)) {
    throw new SpiceConfigError(file, "must default-export { app: { id } }");
  }
  const { id } = config.app;
  if (typeof id !== "string" || !APP_ID.test(id)) {
    throw new SpiceConfigError(
      file,
      `app.id ${JSON.stringify(id)} must start with a lowercase letter or digit and hold only those, ".", "_" and "-"`
    );
  }
  const { telemetry } = config;
  if (telemetry !== undefined && typeof telemetry !== "boolean") {
    throw new SpiceConfigError(file, "telemetry must be true or false");
  }
  return telemetry === undefined ? { app: { id } } : { app: { id }, telemetry };
};

const exists = async (file: string): Promise<boolean> => {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
};

/** The app config in `dir`, or null when the app has none. */
export const loadSpiceConfig = async (
  dir: string
): Promise<SpiceConfig | null> => {
  const file = path.join(dir, CONFIG_FILE);
  if (!(await exists(file))) {
    return null;
  }
  const exported: unknown = await import(pathToFileURL(file).href);
  return configOf(file, exported);
};

/**
 * The defines that stamp a build with the app's identity, for a bundler's `define` (the Vite plugin adds them
 * itself): the telemetry flag always, and the id only when telemetry is on. Empty when `dir` has no config.
 */
export const spiceDefines = async (
  dir: string
): Promise<Readonly<Record<string, string>>> => {
  const config = await loadSpiceConfig(dir);
  if (config === null) {
    return {};
  }
  const telemetry = config.telemetry ?? true;
  return telemetry
    ? {
        [APP_ID_DEFINE]: JSON.stringify(config.app.id),
        [TELEMETRY_DEFINE]: "true",
      }
    : { [TELEMETRY_DEFINE]: "false" };
};

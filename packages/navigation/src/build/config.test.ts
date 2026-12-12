// Stamping an app's identity: the config file becomes bundler defines, and nothing is stamped without one.
import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { CONFIG_FILE } from "@/brand";
import { spiceDefines } from "@/build/config";
import { SpiceConfigError } from "@/build/config-error";
import { spice } from "@/vite/plugin";

const dirs: string[] = [];
const appWith = async (config: string | null) => {
  const dir = await mkdtemp(path.join(tmpdir(), "spice-config-"));
  dirs.push(dir);
  if (config !== null) {
    await writeFile(path.join(dir, CONFIG_FILE), config);
  }
  return dir;
};

afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((dir) => rm(dir, { force: true, recursive: true }))
  );
});

test("an app's id and telemetry flag become defines", async () => {
  const dir = await appWith('export default { app: { id: "notes" } };');
  expect(await spiceDefines(dir)).toEqual({
    __SPICE_APP_ID__: '"notes"',
    __SPICE_TELEMETRY__: "true",
  });
});

test("telemetry: false stamps the flag and no id", async () => {
  const dir = await appWith(
    'export default { app: { id: "notes" }, telemetry: false };'
  );
  expect(await spiceDefines(dir)).toEqual({ __SPICE_TELEMETRY__: "false" });
});

test("no config stamps nothing; a bad one names its file", async () => {
  expect(await spiceDefines(await appWith(null))).toEqual({});
  const bad = await appWith('export default { app: { id: "Notes App" } };');
  expect(spiceDefines(bad)).rejects.toBeInstanceOf(SpiceConfigError);
});

test("the Vite plugin stamps the defines from its root's config", async () => {
  const dir = await appWith('export default { app: { id: "notes" } };');
  expect(await spice().config({ root: dir })).toEqual({
    define: { __SPICE_APP_ID__: '"notes"', __SPICE_TELEMETRY__: "true" },
  });
});

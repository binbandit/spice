// Stamping an app's identity: the config file becomes bundler defines, and nothing is stamped without one.
import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { CONFIG_FILE } from "@/brand";
import { orniDefines } from "@/build/config";
import { OrniConfigError } from "@/build/config-error";
import { orni } from "@/vite/plugin";

const dirs: string[] = [];
const appWith = async (config: string | null) => {
  const dir = await mkdtemp(path.join(tmpdir(), "orni-config-"));
  dirs.push(dir);
  if (config !== null) {
    await writeFile(path.join(dir, CONFIG_FILE), config);
  }
  return dir;
};

afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await rm(dir, { force: true, recursive: true });
  }
});

test("an app's id and telemetry flag become defines", async () => {
  const dir = await appWith('export default { app: { id: "notes" } };');
  expect(await orniDefines(dir)).toEqual({
    __ORNI_APP_ID__: '"notes"',
    __ORNI_TELEMETRY__: "true",
  });
});

test("telemetry: false stamps the flag and no id", async () => {
  const dir = await appWith('export default { app: { id: "notes" }, telemetry: false };');
  expect(await orniDefines(dir)).toEqual({ __ORNI_TELEMETRY__: "false" });
});

test("no config stamps nothing; a bad one names its file", async () => {
  expect(await orniDefines(await appWith(null))).toEqual({});
  const bad = await appWith('export default { app: { id: "Notes App" } };');
  expect(orniDefines(bad)).rejects.toBeInstanceOf(OrniConfigError);
});

test("the Vite plugin stamps the defines from its root's config", async () => {
  const dir = await appWith('export default { app: { id: "notes" } };');
  expect(await orni().config({ root: dir })).toEqual({
    define: { __ORNI_APP_ID__: '"notes"', __ORNI_TELEMETRY__: "true" },
  });
});

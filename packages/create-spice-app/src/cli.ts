#!/usr/bin/env bun
// bun create spice-app <directory> [--local <spice checkout>]
/* oxlint-disable no-console -- a CLI talks on stdout */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import { CLI_NAME } from "@/brand";
import { createApp } from "@/create";
import type { SpiceSource } from "@/create";

const usage = `Usage: bun create spice-app <directory> [options]

Options:
  --local <dir>   Depend on a Spice checkout's packed release (run \`bun run build\` and
                  \`bun run release:verify\` there first) instead of published versions
  -h, --help      Show this help
`;

const here = import.meta.dirname;

// Published, the template sits next to dist/; in the Spice repo it is templates/app.
const templateDir = () => {
  const candidates = [
    path.join(here, "../template"),
    path.join(here, "../../../templates/app"),
  ];
  const found = candidates.find((candidate) =>
    existsSync(path.join(candidate, "package.json"))
  );
  if (found === undefined) {
    throw new Error(`${CLI_NAME} cannot find its template`);
  }
  return found;
};

const ownVersion = async () => {
  const manifest = JSON.parse(
    await readFile(path.join(here, "../package.json"), "utf-8")
  ) as {
    version: string;
  };
  return manifest.version;
};

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    help: { short: "h", type: "boolean" },
    local: { type: "string" },
  },
});

const [directory] = positionals;
if (values.help === true || directory === undefined) {
  console.log(usage);
  process.exit(values.help === true ? 0 : 1);
}

const source: SpiceSource =
  values.local === undefined
    ? { kind: "version", range: `^${await ownVersion()}` }
    : { kind: "local", releaseDir: path.resolve(values.local, ".release") };

const target = path.resolve(directory);
try {
  const { name } = await createApp({ source, target, template: templateDir() });
  // A short path when the app is below here, else the absolute one; no `cd` into the current directory.
  const relative = path.relative(process.cwd(), target);
  const cd = relative.startsWith("..") ? target : relative;
  console.log(`Created ${name} in ${target}

Next:${cd === "" ? "" : `\n  cd ${cd}`}
  bun install
  bun run dev

Read AGENTS.md before building features; it works for coding agents and people.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

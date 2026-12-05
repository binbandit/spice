// Vite plugin (dev server only): runs an agent bridge next to the dev server and tells the page how to reach it.
// The bridge needs Bun, so it runs as a child process: Vite itself may be running on Node.
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import type { Plugin, ResolvedConfig } from "vite";

// Relative on purpose: Vite loads config (and so this plugin) without tsconfig path aliases.
import { bridgeGlobal, cliName } from "../brand";

export interface DevtoolsPluginOptions {
  /** Where agents find `agent.json`; defaults to `node_modules/.cache/<name>` under the Vite root. */
  readonly stateDir?: string;
  /** The Bun executable. */
  readonly bun?: string;
}

interface Endpoint {
  readonly url: string;
  readonly token: string;
}

const isEndpoint = (value: unknown): value is Endpoint =>
  typeof value === "object" &&
  value !== null &&
  "url" in value &&
  "token" in value &&
  typeof value.url === "string" &&
  typeof value.token === "string";

// The CLI with this module's own extension: `cli.ts` next to the sources, `cli.js` in the published `dist`.
const cliPath = fileURLToPath(
  new URL(`../bridge/cli${path.extname(import.meta.url)}`, import.meta.url)
);

interface Started {
  readonly child: ChildProcess;
  readonly endpoint: Endpoint;
}

const exitFailure = async (child: ChildProcess): Promise<never> => {
  const [code] = await once(child, "exit");
  throw new Error(`${cliName} bridge exited with ${String(code)}`);
};

const startChild = async (
  bun: string,
  cwd: string,
  stateDir: string | undefined
): Promise<Started> => {
  const child = spawn(
    bun,
    [
      cliPath,
      "serve",
      "--json",
      "--label",
      cwd,
      ...(stateDir === undefined ? [] : ["--state-dir", stateDir]),
    ],
    { cwd, stdio: ["ignore", "pipe", "inherit"] }
  );
  const { stdout } = child;
  if (stdout === null) {
    throw new Error(`${cliName} bridge has no stdout`);
  }
  // `once` rejects if the child emits `error` (no Bun on PATH, say).
  const [line] = await Promise.race([
    once(createInterface({ input: stdout }), "line"),
    exitFailure(child),
  ]);
  const endpoint: unknown = JSON.parse(String(line));
  if (!isEndpoint(endpoint)) {
    child.kill("SIGTERM");
    throw new Error(
      `${cliName} bridge printed an unexpected line: ${String(line)}`
    );
  }
  return { child, endpoint: { token: endpoint.token, url: endpoint.url } };
};

// Devtools must never stop the dev server: a bridge that fails to start is a warning.
const startOrWarn = async (
  config: ResolvedConfig,
  options: DevtoolsPluginOptions
): Promise<Started | null> => {
  try {
    return await startChild(
      options.bun ?? "bun",
      config.root,
      options.stateDir
    );
  } catch (error) {
    config.logger.warn(
      `${cliName}: agent bridge did not start: ${String(error)}`
    );
    return null;
  }
};

export const spiceDevtools = (options: DevtoolsPluginOptions = {}): Plugin => {
  let started: Promise<Started | null> = Promise.resolve(null);
  return {
    apply: "serve",
    configureServer: (server) => {
      started = startOrWarn(server.config, options);
      server.httpServer?.once("close", async () => {
        const running = await started;
        running?.child.kill("SIGTERM");
      });
    },
    name: cliName,
    transformIndexHtml: async () => {
      const running = await started;
      const endpoint = running?.endpoint;
      return endpoint === undefined
        ? []
        : [
            {
              children: `globalThis[${JSON.stringify(bridgeGlobal)}] = ${JSON.stringify(endpoint)};`,
              injectTo: "head-prepend",
              tag: "script",
            },
          ];
    },
  };
};

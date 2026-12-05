#!/usr/bin/env bun
// The bridge CLI: `serve` runs a bridge; every other command is an agent asking a running one.
import { parseArgs } from "node:util";

import { cliName } from "@/brand";
import { connectAgent } from "@/bridge/agent-client";
import { startBridge } from "@/bridge/server";

const usage = `Usage: ${cliName} <command> [options]

  serve [--port N] [--label L] [--json]   Run a bridge (the Vite plugin does this for you)
        [--max-line-bytes N]              Longest NDJSON line an agent may send
  pages                                   List connected pages
  snapshot                                Print a page's full snapshot
  stores [glob]                           List store rows, optionally filtered by a name glob
  read <store>                            Print a store's encoded value
  navigate <app> <location>               Open a location in a navigation app
  watch <glob...>                         Stream commits of matching stores as NDJSON

Options:
  --page ID          Which page, when several are connected
  --state-dir DIR    Where agent.json lives (default: node_modules/.cache/${cliName})
`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    help: { short: "h", type: "boolean" },
    json: { type: "boolean" },
    label: { type: "string" },
    "max-line-bytes": { type: "string" },
    page: { type: "string" },
    port: { type: "string" },
    "state-dir": { type: "string" },
  },
});

const [command, ...args] = positionals;
const stateDir = values["state-dir"];
const page = values.page === undefined ? {} : { page: values.page };

const print = (value: unknown) =>
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);

const fail = (message: string): never => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

const serve = async () => {
  const bridge = await startBridge({
    ...(stateDir === undefined ? {} : { stateDir }),
    ...(values.label === undefined ? {} : { label: values.label }),
    port: Number(values.port ?? 0),
    ...(values["max-line-bytes"] === undefined
      ? {}
      : { maxLineBytes: Number(values["max-line-bytes"]) }),
  });
  const { discoveryPath, socket, url } = bridge;
  if (values.json === true) {
    process.stdout.write(
      `${JSON.stringify({ discoveryPath, socket, token: bridge.token, url })}\n`
    );
  } else {
    process.stdout.write(
      `${cliName} bridge\n  pages:  ${url}\n  agents: ${socket}\n  discovery: ${discoveryPath}\n`
    );
  }
  const stop = async () => {
    await bridge.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
};

const ask = async () => {
  const globs = command === "watch" ? args : undefined;
  const client = await connectAgent({
    ...(stateDir === undefined ? {} : { stateDir }),
    ...(globs === undefined ? {} : { stores: globs }),
  });
  try {
    switch (command) {
      case "pages": {
        print(await client.request("pages", {}));
        break;
      }
      case "snapshot": {
        print(await client.request("snapshot", page));
        break;
      }
      case "stores": {
        const [glob] = args;
        print(
          await client.request("stores", {
            ...page,
            ...(glob === undefined ? {} : { glob }),
          })
        );
        break;
      }
      case "read": {
        const [name] = args;
        print(
          await client.request("read-store", {
            ...page,
            name: name ?? fail("read needs a store name"),
          })
        );
        break;
      }
      case "navigate": {
        const [app, location] = args;
        if (app === undefined || location === undefined) {
          fail("navigate needs an app and a location");
        }
        print(
          await client.request("navigate", {
            ...page,
            app: app ?? "",
            location: location ?? "",
          })
        );
        break;
      }
      default: {
        if (args.length === 0) {
          fail("watch needs at least one store glob");
        }
        client.onEvent((event) =>
          process.stdout.write(`${JSON.stringify(event)}\n`)
        );
        await client.closed;
      }
    }
  } finally {
    client.close();
  }
};

const commands = new Set([
  "pages",
  "snapshot",
  "stores",
  "read",
  "navigate",
  "watch",
]);

if (values.help === true || command === undefined) {
  process.stdout.write(usage);
} else if (command === "serve") {
  await serve();
} else if (commands.has(command)) {
  try {
    await ask();
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
} else {
  fail(`unknown command "${command}"\n\n${usage}`);
}

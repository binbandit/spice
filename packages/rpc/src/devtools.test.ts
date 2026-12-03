// Edges show in devtools: a served edge registers until it is disposed, a bridge for as long as it lives.
import { afterEach, expect, test } from "bun:test";

import { DEVTOOLS_HOOK_GLOBAL } from "@/brand";
import { bridgeEdge } from "@/client";
import { declareRpcEdge, rpcMethod } from "@/declaration";
import type { EdgeDevtoolsTarget } from "@/devtools";
import { serveEdge } from "@/server";

const notes = declareRpcEdge("notes", {
  methods: { count: rpcMethod<number>().noArgs },
});

const ignore = (): undefined => undefined;

const installHook = () => {
  const targets: EdgeDevtoolsTarget[] = [];
  const released: string[] = [];
  Object.assign(globalThis, {
    [DEVTOOLS_HOOK_GLOBAL]: {
      register: (target: EdgeDevtoolsTarget) => {
        targets.push(target);
        return () => released.push(target.role);
      },
      version: 1,
    },
  });
  return { released, targets };
};

afterEach(() => {
  Reflect.deleteProperty(globalThis, DEVTOOLS_HOOK_GLOBAL);
});

test("serving registers the edge's methods until dispose; bridging registers too", () => {
  const { released, targets } = installHook();
  const server = serveEdge(notes, {
    handlers: { count: { run: () => 3, trust: "open" } },
    transport: { broadcast: ignore, handle: ignore, removeHandler: ignore },
    trust: { open: { kind: "open", why: "a devtools test" } },
  });
  bridgeEdge(notes, {
    invoke: () => Promise.resolve({ ok: true, value: 3 }),
    on: () => ignore,
  });
  expect(targets).toEqual([
    { kind: "rpc-edge", methods: ["count"], name: "notes", role: "serve" },
    { kind: "rpc-edge", methods: ["count"], name: "notes", role: "bridge" },
  ]);
  server.dispose();
  expect(released).toEqual(["serve"]);
});

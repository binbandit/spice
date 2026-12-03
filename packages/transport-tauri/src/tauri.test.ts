import { expect, test } from "bun:test";

import {
  bridgeEdge,
  methodChannel,
  declareRpcEdge,
  rpcMethod,
  rpcString,
  serveEdge,
} from "@usespice/rpc";

import { DEFAULT_PLUGIN } from "@/brand";
import { connectTauri } from "@/tauri";
import type { TauriIpc } from "@/tauri";
import { FakeChannel, fakeCore, tauriRejection } from "@/testing/fake-core";

const greeter = declareRpcEdge("greeter", {
  methods: { greet: rpcMethod<string>().args({ name: rpcString() }) },
});

const served = () => {
  const core = fakeCore("main");
  serveEdge(greeter, {
    handlers: { greet: { run: ({ name }) => `hello ${name}`, trust: "open" } },
    transport: core.server.transport,
    trust: { open: { kind: "open", why: "test" } },
  });
  return core;
};

test("connects once, then posts the calls made in one task together", async () => {
  const core = served();
  const client = bridgeEdge(greeter, await connectTauri({ ipc: core.ipc }));
  const replies = await Promise.all(
    ["a", "b", "c"].map((name) => client.greet({ name }))
  );
  expect(replies).toEqual(["hello a", "hello b", "hello c"]);
  expect(core.commands).toEqual([
    `plugin:${DEFAULT_PLUGIN}|connect`,
    `plugin:${DEFAULT_PLUGIN}|post`,
  ]);
});

test("without batching each call is its own post", async () => {
  const core = served();
  const client = bridgeEdge(
    greeter,
    await connectTauri({ batching: "none", ipc: core.ipc })
  );
  await Promise.all(["a", "b"].map((name) => client.greet({ name })));
  expect(core.commands).toEqual([
    `plugin:${DEFAULT_PLUGIN}|connect`,
    `plugin:${DEFAULT_PLUGIN}|post`,
    `plugin:${DEFAULT_PLUGIN}|post`,
  ]);
});

test("a post the core refuses fails the calls it carried with the core's message", async () => {
  const core = served();
  const refusing: TauriIpc = {
    Channel: core.ipc.Channel,
    invoke: (command, args) =>
      command.endsWith("|post")
        ? tauriRejection("the core is shutting down")
        : core.ipc.invoke(command, args),
  };
  const transport = await connectTauri({ ipc: refusing });
  await expect(
    transport.invoke(methodChannel("greeter", "greet"), { name: "a" })
  ).rejects.toThrow("the core is shutting down");
});

test("a custom plugin name changes both commands", async () => {
  const seen: string[] = [];
  const ipc: TauriIpc = {
    Channel: FakeChannel,
    invoke: (command) => {
      seen.push(command);
      return Promise.resolve(null);
    },
  };
  const transport = await connectTauri({ ipc, plugin: "edges" });
  void transport.invoke(methodChannel("greeter", "greet"), { name: "a" });
  await Promise.resolve();
  expect(seen).toEqual(["plugin:edges|connect", "plugin:edges|post"]);
});

test("a core that is not there fails the connect", async () => {
  const ipc: TauriIpc = {
    Channel: FakeChannel,
    invoke: () => tauriRejection("plugin spice not found"),
  };
  await expect(connectTauri({ ipc })).rejects.toBe("plugin spice not found");
});

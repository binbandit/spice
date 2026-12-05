// A page for bridge tests, run as its own process: `bun test-page.ts <url> <token>`. It creates `cart` and `count`,
// prints `ready` once the bridge asked it to connect, and applies `set <store> <number>` lines from stdin.
import { createStore } from "@usespice/core";

import { connectBridge } from "@/bridge/page";
import { installDevtoolsHook } from "@/collector/hub";

const [url = "", token = ""] = process.argv.slice(2);
installDevtoolsHook();
const stores = new Map([
  ["cart", createStore<unknown>({ items: [1, 2] }, { name: "cart" })],
  ["count", createStore<unknown>(0, { name: "count" })],
]);
connectBridge({ endpoint: { token, url }, label: "test page" });

const setLine = /^set (?<store>\S+) (?<value>\d+)$/u;
for await (const chunk of Bun.stdin.stream()) {
  for (const line of new TextDecoder().decode(chunk).split("\n")) {
    const { store, value } = setLine.exec(line.trim())?.groups ?? {};
    if (store !== undefined) {
      stores.get(store)?.set(Number(value));
    }
  }
}

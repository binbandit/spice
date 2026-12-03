// The page client and the back/forward cache: a hidden page leaves the bridge, and a restored one rejoins it.
import { afterEach, expect, test } from "bun:test";

import { connectBridge } from "@/bridge/page";
import type { BridgeConnection } from "@/bridge/page";
import { uninstallDevtoolsHook } from "@/collector/hub";

const CLOSED = 3;
const sockets: FakeSocket[] = [];

/** Stands in for the bridge: records every socket the page opens, and closes like a browser socket does. */
class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  readonly url: string;
  readyState = 0;
  readonly sent: string[] = [];

  constructor(url: string | URL) {
    super();
    this.url = String(url);
    sockets.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    if (this.readyState !== CLOSED) {
      this.readyState = CLOSED;
      this.dispatchEvent(new Event("close"));
    }
  }
}

let connection: BridgeConnection | null = null;

afterEach(() => {
  connection?.close();
  connection = null;
  sockets.length = 0;
  uninstallDevtoolsHook();
});

const connect = () => {
  connection = connectBridge({
    endpoint: { token: "secret", url: "ws://127.0.0.1:1/page" },
    label: "bfcache",
    WebSocket: FakeSocket as unknown as typeof WebSocket,
  });
};

const pageTransition = (type: "pagehide" | "pageshow", persisted: boolean) =>
  globalThis.dispatchEvent(Object.assign(new Event(type), { persisted }));

test("pagehide closes the socket and schedules no retry", async () => {
  connect();
  expect(sockets).toHaveLength(1);
  expect(sockets[0]?.url).toBe("ws://127.0.0.1:1/page?token=secret");

  pageTransition("pagehide", true);
  expect(sockets[0]?.readyState).toBe(CLOSED);
  // The first retry would come after 500ms; a hidden page must not reconnect from the cache.
  await Bun.sleep(700);
  expect(sockets).toHaveLength(1);
});

test("a persisted pageshow reconnects, a fresh one does not", () => {
  connect();
  pageTransition("pagehide", true);

  pageTransition("pageshow", false);
  expect(sockets).toHaveLength(1);

  pageTransition("pageshow", true);
  expect(sockets).toHaveLength(2);
  expect(sockets[1]?.readyState).not.toBe(CLOSED);
});

test("close stops listening for page transitions", () => {
  connect();
  connection?.close();
  connection = null;
  pageTransition("pagehide", true);
  pageTransition("pageshow", true);
  expect(sockets).toHaveLength(1);
});

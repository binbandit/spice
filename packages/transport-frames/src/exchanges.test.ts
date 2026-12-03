// Served behavior against the golden exchanges the Rust EdgeServer answers identically.
import { expect, test } from "bun:test";

import type { Frame } from "@/frame";
import { framesOf } from "@/frame";
import type { FrameLink } from "@/link";
import { createFrameServer } from "@/server";
import { throughJson } from "@/testing/json";
import { serveNotes } from "@/testing/notes-edge";
import type { NotesSender } from "@/testing/notes-edge";

interface Exchange {
  readonly name: string;
  readonly sender?: NotesSender;
  readonly call: unknown;
  readonly reply?: unknown;
  readonly failure?: { readonly code: string; readonly detailPrefix: string };
}

const { exchanges }: { readonly exchanges: readonly Exchange[] } =
  await Bun.file(new URL("../fixtures/exchanges.json", import.meta.url)).json();

/** Sends one call frame to a fresh notes server and resolves with the reply it posts. */
const answer = async (call: unknown, sender: NotesSender): Promise<Frame> => {
  const server = createFrameServer<NotesSender>({ batching: "none" });
  serveNotes(server.transport);
  const { promise, resolve } = Promise.withResolvers<Frame>();
  const inbound: { receive?: (message: unknown) => void } = {};
  const link: FrameLink = {
    listen: (handler) => {
      inbound.receive = handler;
      return () => null;
    },
    // Through JSON, like the Tauri link the Rust side serves.
    send: (message) => {
      const [frame] = framesOf(throughJson(message));
      if (frame !== undefined) {
        resolve(frame);
      }
    },
  };
  server.connect(link, sender);
  inbound.receive?.(throughJson(call));
  return await promise;
};

const failureOf = (frame: Frame) => {
  const envelope = frame.k === "reply" ? frame.v : null;
  if (
    typeof envelope !== "object" ||
    envelope === null ||
    !("failure" in envelope)
  ) {
    return null;
  }
  const { failure } = envelope;
  return typeof failure === "object" &&
    failure !== null &&
    "code" in failure &&
    "detail" in failure
    ? { code: failure.code, detail: String(failure.detail) }
    : null;
};

for (const exchange of exchanges) {
  test(exchange.name, async () => {
    const reply = await answer(exchange.call, exchange.sender ?? "trusted");
    if (exchange.reply !== undefined) {
      expect<unknown>(reply).toEqual(exchange.reply);
      return;
    }
    expect(reply).toMatchObject({ k: "reply", ok: true });
    const failure = failureOf(reply);
    expect(failure?.code).toBe(exchange.failure?.code ?? "");
    expect(failure?.detail ?? "").toStartWith(
      exchange.failure?.detailPrefix ?? ""
    );
  });
}

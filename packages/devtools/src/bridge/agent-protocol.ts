// The agent protocol (v2): newline-delimited JSON over a local socket.
//
//   agent  -> { hello: agentHello, protocol: 2, token, stores?: globs }
//   bridge -> { hello: bridgeHello, protocol: 2, pages }            or { error } and close
//   agent  -> { id, channel, payload }                              requests
//   bridge -> { id, ok: true, result } | { id, ok: false, error }   replies
//   bridge -> { event, ... }                                        store commits, pages, gaps
import type { gapEvent } from "@/brand";
import { agentHello } from "@/brand";
import type { HookMode, StoreCommit } from "@/protocol";

export { agentHello, bridgeHello, gapEvent } from "@/brand";

export const agentProtocolVersion = 2;

export interface PageInfo {
  readonly id: string;
  readonly label: string;
  readonly hookMode: HookMode | null;
}

export interface AgentHelloMessage {
  readonly hello: typeof agentHello;
  readonly protocol: typeof agentProtocolVersion;
  readonly token: string;
  /** Globs of store names whose commits this agent wants as events; none means no commit events. */
  readonly stores?: readonly string[];
}

/** Every request channel with its payload. `page` may be left out while exactly one page is connected. */
export interface AgentRequests {
  readonly pages: Record<string, never>;
  readonly snapshot: { readonly page?: string };
  readonly stores: { readonly page?: string; readonly glob?: string };
  readonly "read-store": { readonly page?: string; readonly name: string };
  readonly navigate: {
    readonly page?: string;
    readonly app: string;
    readonly location: string;
  };
  readonly subscribe: { readonly stores: readonly string[] };
}

export type AgentChannel = keyof AgentRequests;

export const agentChannels = [
  "pages",
  "snapshot",
  "stores",
  "read-store",
  "navigate",
  "subscribe",
] as const satisfies readonly AgentChannel[];

export interface AgentRequest {
  readonly id: number | string;
  readonly channel: AgentChannel;
  readonly payload: Record<string, unknown>;
}

export type AgentEvent =
  | {
      readonly event: "store-commits";
      readonly page: string;
      readonly commits: readonly StoreCommit[];
    }
  | { readonly event: "page-opened"; readonly page: PageInfo }
  | { readonly event: "page-closed"; readonly page: string }
  /** Events were dropped because the agent read too slowly. */
  | { readonly event: typeof gapEvent; readonly dropped: number };

export type AgentReply =
  | {
      readonly id: number | string;
      readonly ok: true;
      readonly result: unknown;
    }
  | {
      readonly id: number | string | null;
      readonly ok: false;
      readonly error: string;
    };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isStringList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

export const isAgentHello = (value: unknown): value is AgentHelloMessage =>
  isRecord(value) &&
  value.hello === agentHello &&
  value.protocol === agentProtocolVersion &&
  typeof value.token === "string" &&
  (value.stores === undefined || isStringList(value.stores));

const isChannel = (value: unknown): value is AgentChannel =>
  agentChannels.some((channel) => channel === value);

export const isAgentRequest = (value: unknown): value is AgentRequest =>
  isRecord(value) &&
  (typeof value.id === "number" || typeof value.id === "string") &&
  isChannel(value.channel) &&
  (value.payload === undefined || isRecord(value.payload));

/** `*` matches any run of characters, `?` one; everything else is literal. */
const regexSyntax = /[.+^${}()|[\]\\/-]/gu;

export const globMatcher = (
  globs: readonly string[]
): ((name: string) => boolean) => {
  const patterns = globs.map(
    (glob) =>
      new RegExp(
        `^${glob
          .split("")
          .map((char) => {
            if (char === "*") {
              return ".*";
            }
            if (char === "?") {
              return ".";
            }
            return char.replaceAll(regexSyntax, "\\$&");
          })
          .join("")}$`,
        "u"
      )
  );
  return (name) => patterns.some((pattern) => pattern.test(name));
};

/**
 * Splits a byte stream into JSON lines. Returns an error instead of buffering past `maxLineBytes`, so a peer
 * that never sends a newline cannot grow memory without bound.
 */
export const createLineReader = (maxLineBytes: number) => {
  const decoder = new TextDecoder();
  let buffered = "";
  return (
    chunk: Uint8Array
  ): { readonly lines: readonly string[]; readonly overflow: boolean } => {
    buffered += decoder.decode(chunk, { stream: true });
    const parts = buffered.split("\n");
    buffered = parts.pop() ?? "";
    const lines = parts.filter((line) => line.trim() !== "");
    const overflow =
      buffered.length > maxLineBytes ||
      lines.some((line) => line.length > maxLineBytes);
    return { lines, overflow };
  };
};

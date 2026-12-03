export {
  AgentRequestError,
  connectAgent,
  readDiscovery,
} from "@/bridge/agent-client";
export type { AgentClient, ConnectAgentOptions } from "@/bridge/agent-client";
export { agentProtocolVersion, globMatcher } from "@/bridge/agent-protocol";
export type {
  AgentEvent,
  AgentReply,
  AgentRequest,
  AgentRequests,
  PageInfo,
} from "@/bridge/agent-protocol";
export { defaultStateDir, startBridge } from "@/bridge/server";
export type { Bridge, BridgeOptions, Discovery } from "@/bridge/server";

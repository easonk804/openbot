/** Distilled config types (from execution doc §4.8) */

export type GatewayConfig = {
  port?: number;
  wsToken?: string | null;
  webhookToken?: string | null;
  bindHost?: string;
};

export type AgentBindingMatch = {
  channel?: string;
  accountId?: string;
  peer?: { kind: string; id: string };
  guildId?: string;
  teamId?: string;
};

export type AgentBinding = {
  agentId: string;
  match?: AgentBindingMatch;
};

export type AgentEntry = { id: string };

export type SessionConfig = {
  dmScope?: "main" | "per-peer" | "per-channel-peer" | "per-account-channel-peer";
  dmPolicy?: "open" | "allowlist" | "pairing" | "closed" | "disabled";
  groupPolicy?: "open" | "allowlist" | "disabled";
  maxMessagesPerSession?: number;
  maxTokensPerSession?: number;
  pairingStorePath?: string;
  pairingCodeTtlSec?: number;
};

export type ModelConfig = {
  provider?: string;
  apiKey?: string | null;
  baseUrl?: string | null;
};

export type SearchProviderName = "brave" | "tavily" | "serpapi" | string;

export type SearchProviderConfig = {
  enabled?: boolean;
  apiKey?: string | null;
  baseUrl?: string | null;
  defaultLimit?: number;
  timeoutMs?: number;
};

export type SearchToolConfig = {
  strategy?: "fallback" | "single" | string;
  providerOrder?: SearchProviderName[];
  providers?: Record<string, SearchProviderConfig>;
  // legacy single-provider fields kept for backward compatibility
  provider?: SearchProviderName;
  apiKey?: string | null;
  baseUrl?: string | null;
  defaultLimit?: number;
  timeoutMs?: number;
};

export type HttpToolConfig = {
  enabled?: boolean;
  allowDomains?: string[];
  allowHeaders?: string[];
  timeoutMs?: number;
  maxResponseChars?: number;
};

export type ToolsConfig = {
  search?: SearchToolConfig;
  http?: HttpToolConfig;
};

export type OpenBotConfig = {
  gateway?: GatewayConfig;
  agents?: {
    list?: AgentEntry[];
    defaultId?: string;
    bindings?: AgentBinding[];
  };
  channels?: Record<string, unknown>;
  session?: SessionConfig;
  model?: ModelConfig;
  tools?: ToolsConfig;
};

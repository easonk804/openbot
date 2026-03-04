import fs from "node:fs/promises";
import path from "node:path";
import JSON5 from "json5";
import type {
  HttpToolConfig,
  OpenBotConfig,
  SearchProviderConfig,
  SearchToolConfig,
} from "./types.js";

const DEFAULT_CONFIG_PATH = "config/openclaw.json";

const DEFAULT_SEARCH_PROVIDER_ORDER = ["brave", "tavily", "serpapi"];

function normalizeProviderName(name: unknown): string {
  return typeof name === "string" ? name.trim().toLowerCase() : "";
}

function mergeHttpToolConfig(raw: HttpToolConfig | undefined): HttpToolConfig {
  return {
    enabled: typeof raw?.enabled === "boolean" ? raw.enabled : true,
    allowDomains: Array.isArray(raw?.allowDomains)
      ? raw.allowDomains
          .map((v) => (typeof v === "string" ? v.trim() : ""))
          .filter(Boolean)
      : [],
    allowHeaders: Array.isArray(raw?.allowHeaders)
      ? raw.allowHeaders
          .map((v) => (typeof v === "string" ? v.trim().toLowerCase() : ""))
          .filter(Boolean)
      : ["accept", "content-type", "authorization", "x-api-key"],
    timeoutMs: Number(raw?.timeoutMs) || 12_000,
    maxResponseChars: Number(raw?.maxResponseChars) || 12_000,
  };
}

function normalizeSearchProviderConfig(
  base: SearchProviderConfig,
  incoming: SearchProviderConfig | undefined,
): SearchProviderConfig {
  return {
    enabled: typeof incoming?.enabled === "boolean" ? incoming.enabled : base.enabled,
    apiKey: incoming?.apiKey ?? base.apiKey ?? null,
    baseUrl: incoming?.baseUrl ?? base.baseUrl ?? null,
    defaultLimit: incoming?.defaultLimit ?? base.defaultLimit,
    timeoutMs: incoming?.timeoutMs ?? base.timeoutMs,
  };
}

function mergeSearchConfig(raw: SearchToolConfig | undefined): SearchToolConfig {
  const legacyProvider = normalizeProviderName(raw?.provider) || "brave";
  const incomingOrder = Array.isArray(raw?.providerOrder)
    ? raw?.providerOrder.map((p) => normalizeProviderName(p)).filter(Boolean)
    : [];
  const providerOrder = Array.from(
    new Set(
      incomingOrder.length > 0
        ? incomingOrder
        : [legacyProvider, ...DEFAULT_SEARCH_PROVIDER_ORDER.filter((name) => name !== legacyProvider)],
    ),
  );

  const baseProviders: Record<string, SearchProviderConfig> = {
    brave: { enabled: true, apiKey: null, baseUrl: null },
    tavily: { enabled: true, apiKey: null, baseUrl: null },
    serpapi: { enabled: true, apiKey: null, baseUrl: null },
  };

  const incomingProviders = raw?.providers ?? {};
  const allProviderNames = new Set<string>([
    ...DEFAULT_SEARCH_PROVIDER_ORDER,
    ...providerOrder,
    ...Object.keys(incomingProviders).map((name) => normalizeProviderName(name)),
  ]);

  const providers: Record<string, SearchProviderConfig> = {};
  for (const provider of allProviderNames) {
    const key = normalizeProviderName(provider);
    if (!key) continue;
    providers[key] = normalizeSearchProviderConfig(baseProviders[key] ?? { enabled: true }, incomingProviders[key]);
  }

  providers[legacyProvider] = normalizeSearchProviderConfig(providers[legacyProvider] ?? { enabled: true }, {
    apiKey: raw?.apiKey,
    baseUrl: raw?.baseUrl,
    defaultLimit: raw?.defaultLimit,
    timeoutMs: raw?.timeoutMs,
  });

  return {
    strategy: normalizeProviderName(raw?.strategy) || "fallback",
    providerOrder,
    providers,
    provider: legacyProvider,
    apiKey: raw?.apiKey ?? null,
    baseUrl: raw?.baseUrl ?? null,
    defaultLimit: Number(raw?.defaultLimit) || 5,
    timeoutMs: Number(raw?.timeoutMs) || 12000,
  };
}

export async function loadConfig(configPath?: string): Promise<OpenBotConfig> {
  const p = configPath ?? path.join(process.cwd(), DEFAULT_CONFIG_PATH);
  const raw = await fs.readFile(p, "utf-8").catch(() => "{}");
  const parsed = JSON5.parse(raw) as OpenBotConfig;
  const mergedSearch = mergeSearchConfig(parsed.tools?.search);
  const mergedHttp = mergeHttpToolConfig(parsed.tools?.http);
  return {
    gateway: { port: 8765, bindHost: "127.0.0.1", wsToken: null, webhookToken: null, ...parsed.gateway },
    agents: {
      list: [{ id: "main" }],
      defaultId: "main",
      bindings: [],
      ...parsed.agents,
    },
    session: {
      dmScope: "per-channel-peer",
      dmPolicy: "pairing",
      groupPolicy: "open",
      maxMessagesPerSession: 50,
      maxTokensPerSession: 16000,
      pairingStorePath: path.join(process.cwd(), "state", "pairing.json"),
      pairingCodeTtlSec: 900,
      ...parsed.session,
    },
    model: { ...parsed.model },
    channels: parsed.channels ?? {},
    tools: {
      ...(parsed.tools ?? {}),
      search: mergedSearch,
      http: mergedHttp,
    },
  };
}

export function getConfigPath(configPath?: string): string {
  return configPath ?? path.join(process.cwd(), DEFAULT_CONFIG_PATH);
}

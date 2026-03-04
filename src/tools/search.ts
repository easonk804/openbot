import type { SearchProviderConfig, SearchToolConfig } from "../config/types.js";
import type { ToolDef } from "./index.js";

type SearchResult = {
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
  source: string;
};

type ProviderHealth = {
  total: number;
  success: number;
  error: number;
  successRate: number;
  lastErrorAt?: number;
  lastError?: string;
  consecutiveErrors: number;
  lastSuccessAt?: number;
};

const providerHealthMap = new Map<string, ProviderHealth>();

function getOrCreateHealth(provider: string): ProviderHealth {
  let h = providerHealthMap.get(provider);
  if (!h) {
    h = { total: 0, success: 0, error: 0, successRate: 0, consecutiveErrors: 0 };
    providerHealthMap.set(provider, h);
  }
  return h;
}

function recordProviderSuccess(provider: string): void {
  const h = getOrCreateHealth(provider);
  h.total++;
  h.success++;
  h.consecutiveErrors = 0;
  h.successRate = Math.round((h.success / h.total) * 100);
  h.lastSuccessAt = Date.now();
}

function recordProviderError(provider: string, error: string): void {
  const h = getOrCreateHealth(provider);
  h.total++;
  h.error++;
  h.consecutiveErrors++;
  h.successRate = Math.round((h.success / h.total) * 100);
  h.lastErrorAt = Date.now();
  h.lastError = error.slice(0, 200);
}

export function getProviderHealth(provider: string): ProviderHealth | undefined {
  return providerHealthMap.get(provider);
}

export function listProviderHealth(): Array<{ provider: string } & ProviderHealth> {
  return Array.from(providerHealthMap.entries())
    .map(([provider, h]) => ({ provider, ...h }))
    .sort((a, b) => a.provider.localeCompare(b.provider));
}

export function resetProviderHealth(): void {
  providerHealthMap.clear();
}

function getDynamicProviderOrder(baseOrder: string[]): string[] {
  // Sort providers by success rate (descending), then by consecutive errors (ascending)
  const scored = baseOrder.map((provider) => {
    const h = getOrCreateHealth(provider);
    // Score: prioritize high success rate, penalize consecutive errors
    const score = h.successRate - h.consecutiveErrors * 10;
    return { provider, score, health: h };
  });

  // Sort by score descending
  scored.sort((a, b) => b.score - a.score);

  // Return sorted provider names
  return scored.map((s) => s.provider);
}

type ProviderResolvedConfig = {
  provider: string;
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
  defaultLimit: number;
  timeoutMs: number;
};

type ResolvedSearchConfig = {
  strategy: "fallback" | "single";
  providerOrder: string[];
  providers: Record<string, ProviderResolvedConfig>;
};

type SearchAttempt = {
  provider: string;
  ok: boolean;
  count: number;
  error?: string;
};

type ProviderSearchResult = {
  ok: boolean;
  results?: SearchResult[];
  error?: string;
  raw?: unknown;
};

let runtimeSearchConfig: SearchToolConfig = {};
const DEFAULT_PROVIDER_ORDER = ["brave", "tavily", "serpapi"] as const;

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeProvider(value: string): string {
  return value.trim().toLowerCase() || "brave";
}

function normalizeProviderOptional(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function parseProviderOrder(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .map((item) => normalizeProviderOptional(item))
        .filter(Boolean),
    ),
  );
}

function parseBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  const normalized = str(value).toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

function parseStrategy(value: unknown): "fallback" | "single" {
  const normalized = str(value).toLowerCase();
  return normalized === "single" ? "single" : "fallback";
}

function isSupportedProvider(provider: string): boolean {
  return provider === "brave" || provider === "tavily" || provider === "serpapi";
}

function getDefaultBaseUrl(provider: string): string {
  if (provider === "brave") return "https://api.search.brave.com/res/v1/web/search";
  if (provider === "tavily") return "https://api.tavily.com/search";
  if (provider === "serpapi") return "https://serpapi.com/search.json";
  return "";
}

function getProviderKeyFromEnv(provider: string): string {
  if (provider === "brave") return str(process.env.BRAVE_SEARCH_API_KEY);
  if (provider === "tavily") return str(process.env.TAVILY_API_KEY);
  if (provider === "serpapi") return str(process.env.SERPAPI_API_KEY);
  return "";
}

function resolveProviderConfig(args: {
  provider: string;
  providerCfg?: SearchProviderConfig;
  isLegacyProvider: boolean;
  selectedProvider: string;
  paramsApiKey: string;
  paramsBaseUrl: string;
}): ProviderResolvedConfig {
  const { provider, providerCfg, isLegacyProvider, selectedProvider, paramsApiKey, paramsBaseUrl } = args;
  const applyParamOverride = provider === selectedProvider;
  const enabled = typeof providerCfg?.enabled === "boolean" ? providerCfg.enabled : true;

  const apiKey =
    (applyParamOverride ? paramsApiKey : "") ||
    str(providerCfg?.apiKey) ||
    (isLegacyProvider ? str(runtimeSearchConfig.apiKey) : "") ||
    str(process.env.OPENBOT_SEARCH_API_KEY) ||
    getProviderKeyFromEnv(provider);

  const baseUrl =
    (applyParamOverride ? paramsBaseUrl : "") ||
    str(providerCfg?.baseUrl) ||
    (isLegacyProvider ? str(runtimeSearchConfig.baseUrl) : "") ||
    getDefaultBaseUrl(provider);

  const defaultLimit = clamp(
    Number(providerCfg?.defaultLimit) || Number(runtimeSearchConfig.defaultLimit) || 5,
    1,
    20,
  );
  const timeoutMs = clamp(
    Number(providerCfg?.timeoutMs) || Number(runtimeSearchConfig.timeoutMs) || 12_000,
    1_000,
    30_000,
  );

  return {
    provider,
    enabled,
    apiKey,
    baseUrl,
    defaultLimit,
    timeoutMs,
  };
}

function resolveConfig(params: Record<string, unknown>): ResolvedSearchConfig {
  const strategy = parseStrategy(params.strategy ?? runtimeSearchConfig.strategy);
  const requestedProvider = normalizeProviderOptional(params.provider);
  const configuredOrder = parseProviderOrder(runtimeSearchConfig.providerOrder);
  const paramsOrder = parseProviderOrder(params.providerOrder);
  const legacyProvider = normalizeProvider(str(runtimeSearchConfig.provider) || "brave");

  const fallbackOrder =
    paramsOrder.length > 0
      ? paramsOrder
      : configuredOrder.length > 0
        ? configuredOrder
        : [legacyProvider, ...DEFAULT_PROVIDER_ORDER.filter((p) => p !== legacyProvider)];

  const providerOrder = Array.from(
    new Set((requestedProvider ? [requestedProvider] : fallbackOrder).filter(Boolean)),
  );

  const allProviderNames = new Set<string>([
    ...DEFAULT_PROVIDER_ORDER,
    ...providerOrder,
    ...Object.keys(runtimeSearchConfig.providers ?? {}).map((name) => normalizeProvider(name)),
  ]);

  const providers: Record<string, ProviderResolvedConfig> = {};
  const paramsApiKey = str(params.apiKey);
  const paramsBaseUrl = str(params.baseUrl);
  const selectedProvider = requestedProvider || providerOrder[0] || legacyProvider;

  for (const provider of allProviderNames) {
    if (!provider) continue;
    providers[provider] = resolveProviderConfig({
      provider,
      providerCfg: runtimeSearchConfig.providers?.[provider],
      isLegacyProvider: provider === legacyProvider,
      selectedProvider,
      paramsApiKey,
      paramsBaseUrl,
    });
  }

  return {
    strategy,
    providerOrder,
    providers,
  };
}

function normalizeBraveResults(payload: unknown, limit: number): SearchResult[] {
  const rows = Array.isArray((payload as { web?: { results?: unknown[] } })?.web?.results)
    ? ((payload as { web: { results: unknown[] } }).web.results ?? [])
    : [];

  const results: SearchResult[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const url = str(record.url);
    if (!url) continue;

    results.push({
      title: str(record.title) || "(untitled)",
      url,
      snippet: str(record.description) || str(record.snippet),
      publishedAt: str(record.age) || str(record.page_age) || undefined,
      source: "brave",
    });

    if (results.length >= limit) break;
  }

  return results;
}

async function searchWithBrave(args: {
  query: string;
  limit: number;
  site: string;
  freshness: string;
  cfg: ProviderResolvedConfig;
  includeRaw: boolean;
}): Promise<ProviderSearchResult> {
  const { query, limit, site, freshness, cfg } = args;
  const url = new URL(cfg.baseUrl);
  url.searchParams.set("q", site ? `${query} site:${site}` : query);
  url.searchParams.set("count", String(limit));
  if (freshness) {
    url.searchParams.set("freshness", freshness);
  }

  try {
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "X-Subscription-Token": cfg.apiKey,
      },
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });

    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg = str(payload.error) || str(payload.message) || `HTTP ${res.status}`;
      return { ok: false, error: msg, raw: args.includeRaw ? payload : undefined };
    }

    return {
      ok: true,
      results: normalizeBraveResults(payload, limit),
      raw: args.includeRaw ? payload : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: String((err as Error).message || err),
    };
  }
}

function normalizeTavilyResults(payload: unknown, limit: number): SearchResult[] {
  const rows = Array.isArray((payload as { results?: unknown[] })?.results)
    ? ((payload as { results: unknown[] }).results ?? [])
    : [];

  const results: SearchResult[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const url = str(record.url);
    if (!url) continue;
    results.push({
      title: str(record.title) || "(untitled)",
      url,
      snippet: str(record.content) || str(record.snippet) || str(record.description),
      publishedAt: str(record.published_date) || str(record.crawled_at) || undefined,
      source: "tavily",
    });
    if (results.length >= limit) break;
  }
  return results;
}

async function searchWithTavily(args: {
  query: string;
  limit: number;
  site: string;
  freshness: string;
  cfg: ProviderResolvedConfig;
  includeRaw: boolean;
}): Promise<ProviderSearchResult> {
  const { query, limit, site, freshness, cfg } = args;
  const body: Record<string, unknown> = {
    api_key: cfg.apiKey,
    query: site ? `${query} site:${site}` : query,
    max_results: limit,
    search_depth: "basic",
  };
  if (freshness) {
    body.time_range = freshness;
  }

  try {
    const res = await fetch(cfg.baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });

    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg = str(payload.error) || str(payload.detail) || str(payload.message) || `HTTP ${res.status}`;
      return { ok: false, error: msg, raw: args.includeRaw ? payload : undefined };
    }

    return {
      ok: true,
      results: normalizeTavilyResults(payload, limit),
      raw: args.includeRaw ? payload : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: String((err as Error).message || err),
    };
  }
}

function mapSerpFreshnessToTbs(freshness: string): string {
  const normalized = freshness.toLowerCase();
  if (normalized === "day") return "qdr:d";
  if (normalized === "week") return "qdr:w";
  if (normalized === "month") return "qdr:m";
  if (normalized === "year") return "qdr:y";
  return "";
}

function normalizeSerpResults(payload: unknown, limit: number): SearchResult[] {
  const rows = Array.isArray((payload as { organic_results?: unknown[] })?.organic_results)
    ? ((payload as { organic_results: unknown[] }).organic_results ?? [])
    : [];
  const results: SearchResult[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const url = str(record.link);
    if (!url) continue;
    results.push({
      title: str(record.title) || "(untitled)",
      url,
      snippet: str(record.snippet) || str(record.snippet_highlighted_words),
      publishedAt: str(record.date) || undefined,
      source: "serpapi",
    });
    if (results.length >= limit) break;
  }
  return results;
}

async function searchWithSerpApi(args: {
  query: string;
  limit: number;
  site: string;
  freshness: string;
  cfg: ProviderResolvedConfig;
  includeRaw: boolean;
}): Promise<ProviderSearchResult> {
  const { query, limit, site, freshness, cfg } = args;
  const q = site ? `${query} site:${site}` : query;
  const url = new URL(cfg.baseUrl);
  url.searchParams.set("q", q);
  url.searchParams.set("api_key", cfg.apiKey);
  url.searchParams.set("num", String(limit));
  const tbs = freshness ? mapSerpFreshnessToTbs(freshness) : "";
  if (tbs) {
    url.searchParams.set("tbs", tbs);
  }

  try {
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });

    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg = str(payload.error) || str(payload.message) || `HTTP ${res.status}`;
      return { ok: false, error: msg, raw: args.includeRaw ? payload : undefined };
    }

    if (str(payload.error)) {
      return { ok: false, error: str(payload.error), raw: args.includeRaw ? payload : undefined };
    }

    return {
      ok: true,
      results: normalizeSerpResults(payload, limit),
      raw: args.includeRaw ? payload : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: String((err as Error).message || err),
    };
  }
}

async function searchWithProvider(args: {
  provider: string;
  query: string;
  limit: number;
  site: string;
  freshness: string;
  cfg: ProviderResolvedConfig;
  includeRaw: boolean;
}): Promise<ProviderSearchResult> {
  const { provider, query, limit, site, freshness, cfg, includeRaw } = args;
  if (provider === "brave") {
    return await searchWithBrave({ query, limit, site, freshness, cfg, includeRaw });
  }
  if (provider === "tavily") {
    return await searchWithTavily({ query, limit, site, freshness, cfg, includeRaw });
  }
  if (provider === "serpapi") {
    return await searchWithSerpApi({ query, limit, site, freshness, cfg, includeRaw });
  }
  return { ok: false, error: `search provider is not supported yet: ${provider}` };
}

export function configureSearchTool(cfg?: SearchToolConfig | null): void {
  runtimeSearchConfig = cfg ? { ...cfg } : {};
}

export const searchTool: ToolDef = {
  name: "search",
  schema: {
    name: "search",
    description: "Search the web and return structured results (title, url, snippet)",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query" },
        limit: { type: "number", description: "Number of results (1-20)" },
        site: { type: "string", description: "Optional domain filter, e.g. techcrunch.com" },
        freshness: {
          type: "string",
          description: "Optional freshness hint, e.g. day/week/month/year",
        },
        provider: { type: "string", description: "Optional provider override" },
        providerOrder: {
          type: "array",
          description: "Optional provider order override (for fallback strategy)",
          items: { type: "string" },
        },
        strategy: {
          type: "string",
          description: "Strategy override: fallback or single",
        },
        apiKey: { type: "string", description: "Optional API key override" },
        baseUrl: { type: "string", description: "Optional provider endpoint override" },
        includeRaw: { type: "boolean", description: "Include provider raw payload in response" },
      },
      required: ["query"],
    },
  },
  async handler(_ctx, params) {
    const query = str(params.query);
    if (!query) {
      return { ok: false, error: "query is required" };
    }

    const cfg = resolveConfig(params);
    const site = str(params.site);
    const freshness = str(params.freshness);

    const includeRaw = parseBoolean(params.includeRaw);
    const attempts: SearchAttempt[] = [];

    // Use dynamic provider order for fallback strategy
    const providerOrder = cfg.strategy === "fallback" 
      ? getDynamicProviderOrder(cfg.providerOrder)
      : cfg.providerOrder;

    for (const provider of providerOrder) {
      const providerCfg = cfg.providers[provider];
      if (!providerCfg || !providerCfg.enabled) {
        attempts.push({
          provider,
          ok: false,
          count: 0,
          error: "provider disabled",
        });
        continue;
      }

      if (!isSupportedProvider(provider)) {
        attempts.push({
          provider,
          ok: false,
          count: 0,
          error: `search provider is not supported yet: ${provider}`,
        });
        if (cfg.strategy === "single") break;
        continue;
      }

      const limit = clamp(Number(params.limit) || providerCfg.defaultLimit, 1, 20);

      if (!providerCfg.apiKey) {
        attempts.push({
          provider,
          ok: false,
          count: 0,
          error:
            "search api key is required (set providers.<name>.apiKey or OPENBOT_SEARCH_API_KEY / provider env key)",
        });
        if (cfg.strategy === "single") break;
        continue;
      }

      if (!providerCfg.baseUrl) {
        attempts.push({
          provider,
          ok: false,
          count: 0,
          error: `search baseUrl is not configured for provider: ${provider}`,
        });
        if (cfg.strategy === "single") break;
        continue;
      }

      const result = await searchWithProvider({
        provider,
        query,
        limit,
        site,
        freshness,
        cfg: providerCfg,
        includeRaw,
      });

      const count = result.results?.length ?? 0;
      attempts.push({
        provider,
        ok: result.ok,
        count,
        error: result.error,
      });

      // Record health status
      if (result.ok) {
        recordProviderSuccess(provider);
      } else {
        recordProviderError(provider, result.error || "unknown error");
      }

      if (result.ok) {
        return {
          ok: true,
          strategy: cfg.strategy,
          query,
          providerUsed: provider,
          results: result.results ?? [],
          attempts,
          ...(includeRaw ? { raw: result.raw ?? null } : {}),
        };
      }

      if (cfg.strategy === "single") {
        break;
      }
    }

    return {
      ok: false,
      strategy: cfg.strategy,
      query,
      attempts,
      error: attempts.length > 0 ? "all configured providers failed" : "no search providers configured",
    };
  },
};

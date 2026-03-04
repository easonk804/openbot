import type { HttpToolConfig } from "../config/types.js";
import type { ToolDef } from "./index.js";

type RuntimeHttpConfig = Required<HttpToolConfig>;

const DEFAULT_HTTP_CONFIG: RuntimeHttpConfig = {
  enabled: true,
  allowDomains: [],
  allowHeaders: ["accept", "content-type", "authorization", "x-api-key"],
  timeoutMs: 12_000,
  maxResponseChars: 12_000,
};

let runtimeHttpConfig: RuntimeHttpConfig = { ...DEFAULT_HTTP_CONFIG };

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asLowerSet(values: string[]): Set<string> {
  return new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean));
}

function parseCsvEnv(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function isAllowedDomain(url: string, allowDomains: string[]): boolean {
  if (allowDomains.length === 0) return true;
  const host = hostOf(url);
  if (!host) return false;
  return allowDomains.some((domain) => {
    const normalized = domain.toLowerCase();
    return host === normalized || host.endsWith(`.${normalized}`);
  });
}

function sanitizeHeaders(input: unknown, allowedHeaders: Set<string>): Record<string, string> {
  if (!input || typeof input !== "object") return {};
  const output: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    const normalized = key.trim().toLowerCase();
    if (!normalized || !allowedHeaders.has(normalized)) continue;
    const v = str(value);
    if (!v) continue;
    output[key] = v;
  }
  return output;
}

function trimBody(text: string, maxChars: number): string {
  return text.length > maxChars ? `${text.slice(0, maxChars)}...` : text;
}

export function configureHttpTool(cfg?: HttpToolConfig | null): void {
  const envDomains = parseCsvEnv(process.env.OPENBOT_HTTP_ALLOW_DOMAINS);
  const envHeaders = parseCsvEnv(process.env.OPENBOT_HTTP_ALLOW_HEADERS);

  runtimeHttpConfig = {
    enabled: typeof cfg?.enabled === "boolean" ? cfg.enabled : DEFAULT_HTTP_CONFIG.enabled,
    allowDomains:
      Array.isArray(cfg?.allowDomains) && cfg?.allowDomains.length > 0
        ? cfg.allowDomains.map((v: unknown) => str(v)).filter(Boolean)
        : envDomains,
    allowHeaders:
      Array.isArray(cfg?.allowHeaders) && cfg?.allowHeaders.length > 0
        ? cfg.allowHeaders.map((v: unknown) => str(v).toLowerCase()).filter(Boolean)
        : envHeaders.length > 0
          ? envHeaders.map((v) => v.toLowerCase())
          : [...DEFAULT_HTTP_CONFIG.allowHeaders],
    timeoutMs: Math.max(1000, Math.min(Number(cfg?.timeoutMs) || DEFAULT_HTTP_CONFIG.timeoutMs, 30_000)),
    maxResponseChars: Math.max(
      100,
      Math.min(Number(cfg?.maxResponseChars) || DEFAULT_HTTP_CONFIG.maxResponseChars, 100_000),
    ),
  };
}

export const httpTool: ToolDef = {
  name: "http",
  schema: {
    name: "http",
    description: "Perform safe HTTP requests with optional domain and header allowlists",
    parameters: {
      type: "object",
      properties: {
        method: { type: "string", description: "HTTP method: GET or POST" },
        url: { type: "string", description: "Target URL" },
        headers: { type: "object", description: "Optional headers (allowlisted only)" },
        body: { type: "string", description: "Optional request body for POST" },
        timeoutMs: { type: "number", description: "Optional timeout override" },
      },
      required: ["url"],
    },
  },
  policy: {
    riskLevel: "medium",
    timeoutMs: DEFAULT_HTTP_CONFIG.timeoutMs,
    concurrency: 4,
    requiresApproval: false,
  },
  async handler(_ctx, params) {
    if (!runtimeHttpConfig.enabled) {
      return { ok: false, error: "http tool is disabled by config" };
    }

    const method = str(params.method || "GET").toUpperCase();
    const url = str(params.url);
    if (!url || (!url.startsWith("http://") && !url.startsWith("https://"))) {
      return { ok: false, error: "url must be a valid http/https URL" };
    }
    if (method !== "GET" && method !== "POST") {
      return { ok: false, error: "method must be GET or POST" };
    }

    if (!isAllowedDomain(url, runtimeHttpConfig.allowDomains)) {
      return {
        ok: false,
        error: "domain is not in allowlist",
        allowDomains: runtimeHttpConfig.allowDomains,
      };
    }

    const headers = sanitizeHeaders(params.headers, asLowerSet(runtimeHttpConfig.allowHeaders));
    const body = method === "POST" ? str(params.body) : "";
    if (method === "POST" && !Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
      headers["Content-Type"] = "application/json";
    }

    const timeoutMs = Math.max(
      1000,
      Math.min(Number(params.timeoutMs) || runtimeHttpConfig.timeoutMs, 30_000),
    );

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: method === "POST" ? body : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await response.text();
      return {
        ok: response.ok,
        status: response.status,
        url,
        method,
        contentType: response.headers.get("content-type") ?? "",
        body: trimBody(text, runtimeHttpConfig.maxResponseChars),
      };
    } catch (err) {
      return {
        ok: false,
        error: String((err as Error).message || err),
      };
    }
  },
};

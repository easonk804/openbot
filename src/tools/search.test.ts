import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { configureSearchTool, searchTool } from "./search.js";

let server: Server;
let baseUrl = "";

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (url.pathname === "/brave") {
      const q = url.searchParams.get("q") ?? "";
      if (q.includes("fail-brave") || q.includes("trigger-http-error")) {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "brave bad gateway" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          web: {
            results: [
              {
                title: "Alpha Edu AI",
                url: "https://example.com/alpha",
                description: "AI tutoring startup in US",
                age: "2025-04-01",
              },
            ],
          },
        }),
      );
      return;
    }

    if (url.pathname === "/tavily") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf-8") || "{}") as {
        query?: string;
      };
      if ((body.query ?? "").includes("fail-tavily")) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "tavily internal error" }));
        return;
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          results: [
            {
              title: "Tavily Result",
              url: "https://example.com/tavily",
              content: "From tavily fallback",
              published_date: "2024-12-01",
            },
          ],
          source: "tavily-mock",
        }),
      );
      return;
    }

    if (url.pathname === "/serpapi") {
      const q = url.searchParams.get("q") ?? "";
      if (q.includes("fail-serpapi")) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "serpapi bad request" }));
        return;
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          organic_results: [
            {
              title: "Serp Result",
              link: "https://example.com/serp",
              snippet: "From serpapi",
              date: "2023-09-01",
            },
          ],
        }),
      );
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "route not found" }));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("server not listening");
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  configureSearchTool(null);
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

beforeEach(() => {
  configureSearchTool({
    strategy: "fallback",
    providerOrder: ["brave", "tavily", "serpapi"],
    provider: "brave",
    defaultLimit: 5,
    timeoutMs: 5_000,
    providers: {
      brave: { apiKey: "brave-key", baseUrl: `${baseUrl}/brave` },
      tavily: { apiKey: "tavily-key", baseUrl: `${baseUrl}/tavily` },
      serpapi: { apiKey: "serpapi-key", baseUrl: `${baseUrl}/serpapi` },
    },
  });
});

describe("search tool", () => {
  it("validates required query", async () => {
    const result = (await searchTool.handler(
      { sessionKey: "agent:main:test" },
      { query: "" },
    )) as { ok: boolean; error?: string };

    expect(result.ok).toBe(false);
    expect(result.error).toContain("query is required");
  });

  it("returns error when api key is not configured", async () => {
    configureSearchTool({
      strategy: "single",
      provider: "brave",
      providerOrder: ["brave"],
      providers: {
        brave: { apiKey: null, baseUrl: `${baseUrl}/brave` },
      },
    });
    const result = (await searchTool.handler(
      { sessionKey: "agent:main:test" },
      { query: "ai education" },
    )) as { ok: boolean; error?: string };

    expect(result.ok).toBe(false);
    expect(result.error).toContain("all configured providers failed");
  });

  it("returns normalized results for brave provider (legacy compatible)", async () => {
    configureSearchTool({
      provider: "brave",
      apiKey: "legacy-key",
      baseUrl: `${baseUrl}/brave`,
      defaultLimit: 5,
      timeoutMs: 5_000,
    });

    const result = (await searchTool.handler(
      { sessionKey: "agent:main:test" },
      { query: "us ai education startup", limit: 1 },
    )) as {
      ok: boolean;
      provider: string;
      query: string;
      providerUsed: string;
      attempts: Array<{ provider: string; ok: boolean }>;
      results: Array<{ title: string; url: string; snippet: string; source: string }>;
    };

    expect(result.ok).toBe(true);
    expect(result.providerUsed).toBe("brave");
    expect(result.provider).toBeUndefined();
    expect(result.query).toBe("us ai education startup");
    expect(result.results).toHaveLength(1);
    expect(result.results[0]?.url).toContain("example.com/alpha");
    expect(result.results[0]?.source).toBe("brave");
    expect(result.attempts[0]?.provider).toBe("brave");
  });

  it("falls back to tavily when brave fails", async () => {
    const result = (await searchTool.handler(
      { sessionKey: "agent:main:test" },
      { query: "fail-brave us ai education startup" },
    )) as {
      ok: boolean;
      providerUsed?: string;
      attempts: Array<{ provider: string; ok: boolean }>;
      results?: Array<{ source: string }>;
    };

    expect(result.ok).toBe(true);
    expect(result.providerUsed).toBe("tavily");
    expect(result.attempts).toHaveLength(2);
    expect(result.attempts[0]?.provider).toBe("brave");
    expect(result.attempts[0]?.ok).toBe(false);
    expect(result.attempts[1]?.provider).toBe("tavily");
    expect(result.results?.[0]?.source).toBe("tavily");
  });

  it("honors single strategy and does not fallback", async () => {
    const result = (await searchTool.handler(
      { sessionKey: "agent:main:test" },
      { query: "fail-brave us ai education startup", strategy: "single", provider: "brave" },
    )) as { ok: boolean; attempts: Array<{ provider: string }>; error?: string };

    expect(result.ok).toBe(false);
    expect(result.attempts).toHaveLength(1);
    expect(result.attempts[0]?.provider).toBe("brave");
    expect(result.error).toContain("all configured providers failed");
  });

  it("supports serpapi provider", async () => {
    const result = (await searchTool.handler(
      { sessionKey: "agent:main:test" },
      { query: "serpapi query", provider: "serpapi", freshness: "month" },
    )) as {
      ok: boolean;
      providerUsed?: string;
      results?: Array<{ source: string; url: string }>;
    };

    expect(result.ok).toBe(true);
    expect(result.providerUsed).toBe("serpapi");
    expect(result.results?.[0]?.source).toBe("serpapi");
    expect(result.results?.[0]?.url).toContain("example.com/serp");
  });

  it("returns provider error for unsupported provider", async () => {
    const result = (await searchTool.handler(
      { sessionKey: "agent:main:test" },
      { query: "hello", provider: "unknown", strategy: "single" },
    )) as { ok: boolean; attempts: Array<{ provider: string; error?: string }>; error?: string };

    expect(result.ok).toBe(false);
    expect(result.attempts[0]?.error).toContain("not supported yet");
  });

  it("supports includeRaw in provider response", async () => {
    const result = (await searchTool.handler(
      { sessionKey: "agent:main:test" },
      { query: "fail-brave use tavily", includeRaw: true },
    )) as { ok: boolean; providerUsed?: string; raw?: unknown };

    expect(result.ok).toBe(true);
    expect(result.providerUsed).toBe("tavily");
    expect(result.raw).toBeTruthy();
  });

  it("surfaces upstream HTTP errors when all providers fail", async () => {
    const result = (await searchTool.handler(
      { sessionKey: "agent:main:test" },
      {
        query: "trigger-http-error",
        providerOrder: ["brave"],
        strategy: "single",
      },
    )) as { ok: boolean; attempts: Array<{ error?: string }>; error?: string };

    expect(result.ok).toBe(false);
    expect(result.attempts[0]?.error).toContain("brave bad gateway");
    expect(result.error).toContain("all configured providers failed");
  });
});

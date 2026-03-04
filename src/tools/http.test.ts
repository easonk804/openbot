import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { configureHttpTool, httpTool } from "./http.js";

let server: Server;
let baseUrl = "";

beforeAll(async () => {
  server = createServer(async (req, res) => {
    if (req.url === "/ok" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("hello-http");
      return;
    }

    if (req.url === "/echo" && req.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      }
      const body = Buffer.concat(chunks).toString("utf-8");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ body }));
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("not found");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("server not listening");
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

beforeEach(() => {
  configureHttpTool({
    enabled: true,
    allowDomains: ["127.0.0.1"],
    timeoutMs: 5_000,
    maxResponseChars: 500,
  });
});

afterAll(async () => {
  configureHttpTool(null);
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe("http tool", () => {
  it("supports GET requests", async () => {
    const result = (await httpTool.handler(
      { sessionKey: "agent:main:http" },
      { method: "GET", url: `${baseUrl}/ok` },
    )) as { ok: boolean; status: number; body: string };

    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);
    expect(result.body).toContain("hello-http");
  });

  it("supports POST requests", async () => {
    const result = (await httpTool.handler(
      { sessionKey: "agent:main:http" },
      {
        method: "POST",
        url: `${baseUrl}/echo`,
        headers: { "content-type": "text/plain" },
        body: "ping",
      },
    )) as { ok: boolean; body: string };

    expect(result.ok).toBe(true);
    expect(result.body).toContain("ping");
  });

  it("blocks requests outside allowlist", async () => {
    const result = (await httpTool.handler(
      { sessionKey: "agent:main:http" },
      { url: "https://example.com" },
    )) as { ok: boolean; error: string };

    expect(result.ok).toBe(false);
    expect(result.error).toContain("allowlist");
  });
});

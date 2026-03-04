import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import { handleWebhookIngress, registerBuiltinWebhookHandlers } from "./webhooks.js";
import type { OpenBotConfig } from "../config/types.js";

let server: Server;
let baseUrl = "";
let calls: Array<{ sessionKey: string; message: string }> = [];
let cfg: OpenBotConfig;

beforeAll(async () => {
  vi.stubEnv("OPENBOT_WEBHOOK_TOKEN", "");
  vi.stubEnv("GOOGLECHAT_VERIFY_TOKEN", "");
  registerBuiltinWebhookHandlers();
  cfg = {
    gateway: { webhookToken: "bench-token", bindHost: "127.0.0.1" },
    channels: {},
    session: {},
  };
  server = createServer(async (req, res) => {
    const pathname = (req.url ?? "/").split("?")[0] ?? "/";
    const handled = await handleWebhookIngress({
      pathname,
      req,
      res,
      cfg,
      onAutomationTrigger: async ({ sessionKey, message }) => {
        calls.push({ sessionKey, message });
        return { ok: true, text: "ok" };
      },
    });
    if (!handled) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("not found");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("server not listening");
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe("webhook agent automation", () => {
  it("accepts valid token and triggers automation callback", async () => {
    cfg = {
      gateway: { webhookToken: "bench-token", bindHost: "127.0.0.1" },
      channels: {},
      session: {},
    };
    calls = [];
    const res = await fetch(`${baseUrl}/webhook/agent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-openbot-token": "bench-token",
      },
      body: JSON.stringify({ sessionKey: "agent:main:auto", message: "run" }),
    });

    expect(res.status).toBe(200);
    const payload = (await res.json()) as { ok: boolean; text?: string };
    expect(payload.ok).toBe(true);
    expect(calls).toEqual([{ sessionKey: "agent:main:auto", message: "run" }]);
  });

  it("rejects invalid token", async () => {
    cfg = {
      gateway: { webhookToken: "bench-token", bindHost: "127.0.0.1" },
      channels: {},
      session: {},
    };
    calls = [];
    const res = await fetch(`${baseUrl}/webhook/agent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-openbot-token": "wrong",
      },
      body: JSON.stringify({ sessionKey: "agent:main:auto", message: "run" }),
    });

    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("rejects missing token on non-local bind host", async () => {
    cfg = {
      gateway: { webhookToken: null, wsToken: null, bindHost: "0.0.0.0" },
      channels: {},
      session: {},
    };
    calls = [];
    const res = await fetch(`${baseUrl}/webhook/agent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionKey: "agent:main:auto", message: "run" }),
    });
    expect(res.status).toBe(503);
    const payload = (await res.json()) as { ok: boolean; error?: string };
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("required");
    expect(calls).toHaveLength(0);
  });

  it("allows missing token for local development bind host", async () => {
    cfg = {
      gateway: { webhookToken: null, wsToken: null, bindHost: "127.0.0.1" },
      channels: {},
      session: {},
    };
    calls = [];
    const res = await fetch(`${baseUrl}/webhook/agent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionKey: "agent:main:auto", message: "run" }),
    });
    expect(res.status).toBe(200);
    expect(calls).toEqual([{ sessionKey: "agent:main:auto", message: "run" }]);
  });
});

describe("channel webhook token policy", () => {
  const googlechatPayload = {
    type: "MESSAGE",
    space: { name: "spaces/AAA", type: "ROOM" },
    message: {
      name: "spaces/AAA/messages/1",
      sender: { name: "users/123" },
      text: "hi from gchat",
    },
  };

  it("rejects missing channel verify token on non-local bind host", async () => {
    cfg = {
      gateway: { bindHost: "0.0.0.0" },
      channels: { googlechat: {} },
      session: {},
    };
    const res = await fetch(`${baseUrl}/webhook/googlechat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(googlechatPayload),
    });
    expect(res.status).toBe(503);
    const payload = (await res.json()) as { ok: boolean; error?: string };
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("verifyToken is required");
  });

  it("rejects missing line verify token on non-local bind host", async () => {
    cfg = {
      gateway: { bindHost: "0.0.0.0" },
      channels: { line: {} },
      session: {},
    };
    const res = await fetch(`${baseUrl}/webhook/line`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        events: [
          {
            webhookEventId: "line-test-1",
            source: { userId: "U123" },
            message: { type: "text", text: "hello" },
          },
        ],
      }),
    });
    expect(res.status).toBe(503);
    const payload = (await res.json()) as { ok: boolean; error?: string };
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("verifyToken is required");
  });

  it("rejects missing feishu verify token on non-local bind host", async () => {
    cfg = {
      gateway: { bindHost: "0.0.0.0" },
      channels: { feishu: {} },
      session: {},
    };
    const res = await fetch(`${baseUrl}/webhook/feishu`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        header: { event_id: "feishu-test-1" },
        event: {
          message: { chat_type: "p2p", content: { text: "hello" } },
          sender: { sender_id: { open_id: "ou_123" } },
        },
      }),
    });
    expect(res.status).toBe(503);
    const payload = (await res.json()) as { ok: boolean; error?: string };
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("verifyToken is required");
  });

  it("allows missing channel verify token for local development bind host", async () => {
    cfg = {
      gateway: { bindHost: "127.0.0.1" },
      channels: { googlechat: {} },
      session: {},
    };
    const res = await fetch(`${baseUrl}/webhook/googlechat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(googlechatPayload),
    });
    expect(res.status).toBe(200);
  });

  it("rejects wrong channel token when verifyToken is configured", async () => {
    cfg = {
      gateway: { bindHost: "0.0.0.0" },
      channels: { googlechat: { verifyToken: "gchat-secret" } },
      session: {},
    };
    const res = await fetch(`${baseUrl}/webhook/googlechat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-openbot-token": "wrong",
      },
      body: JSON.stringify(googlechatPayload),
    });
    expect(res.status).toBe(403);
  });
});

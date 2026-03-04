import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import { appendMessages, clearSession } from "../session/store.js";
import type { OpenBotConfig } from "../config/types.js";
import { handlePanelApi } from "./panel.js";

let server: Server;
let baseUrl = "";
let cfg: OpenBotConfig;
let calls: Array<{ sessionKey: string; message: string }> = [];

beforeAll(async () => {
  vi.stubEnv("OPENBOT_WEBHOOK_TOKEN", "");
  cfg = {
    gateway: { bindHost: "127.0.0.1", webhookToken: null, wsToken: null },
    model: { apiKey: "sk-test" },
    channels: {},
    session: {},
  };

  server = createServer(async (req, res) => {
    const pathname = (req.url ?? "/").split("?")[0] ?? "/";
    const handled = await handlePanelApi({
      pathname,
      req,
      res,
      ctx: {
        cfg,
        runAgentForSession: async (sessionKey, message) => {
          calls.push({ sessionKey, message });
          return `echo:${message}`;
        },
      },
    });
    if (!handled) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "not found" }));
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

describe("gateway panel api", () => {
  it("returns health for local bindHost without token", async () => {
    cfg = {
      gateway: { bindHost: "127.0.0.1", webhookToken: null, wsToken: null, port: 8765 },
      model: { apiKey: null },
      channels: {},
      session: {},
    };

    const res = await fetch(`${baseUrl}/api/panel/health`);
    expect(res.status).toBe(200);
    const payload = (await res.json()) as { ok: boolean; security?: { remotePanelAuth?: boolean } };
    expect(payload.ok).toBe(true);
    expect(payload.security?.remotePanelAuth).toBe(false);
  });

  it("rejects non-local panel requests when token is not configured", async () => {
    cfg = {
      gateway: { bindHost: "0.0.0.0", webhookToken: null, wsToken: null },
      channels: {},
      session: {},
    };

    const res = await fetch(`${baseUrl}/api/panel/health`);
    expect(res.status).toBe(503);
  });

  it("enforces configured token for non-local bindHost", async () => {
    cfg = {
      gateway: { bindHost: "0.0.0.0", webhookToken: "panel-secret", wsToken: null },
      channels: {},
      session: {},
    };

    const denied = await fetch(`${baseUrl}/api/panel/health`, {
      headers: { "x-openbot-token": "wrong" },
    });
    expect(denied.status).toBe(403);

    const ok = await fetch(`${baseUrl}/api/panel/health`, {
      headers: { "x-openbot-token": "panel-secret" },
    });
    expect(ok.status).toBe(200);
  });

  it("lists sessions, reads messages, and sends message through callback", async () => {
    cfg = {
      gateway: { bindHost: "127.0.0.1", webhookToken: null, wsToken: null },
      model: { apiKey: "sk-test" },
      channels: {},
      session: {},
    };
    calls = [];

    const sessionKey = `panel-test-${Date.now()}`;
    await appendMessages(sessionKey, [{ role: "user", content: "hello", timestamp: Date.now() }], 50);

    const listRes = await fetch(`${baseUrl}/api/panel/sessions?limit=200&q=panel-test`);
    expect(listRes.status).toBe(200);
    const listPayload = (await listRes.json()) as { ok: boolean; sessions: string[] };
    expect(listPayload.ok).toBe(true);
    expect(listPayload.sessions).toContain(sessionKey);

    const messagesRes = await fetch(
      `${baseUrl}/api/panel/sessions/${encodeURIComponent(sessionKey)}/messages?limit=20`,
    );
    expect(messagesRes.status).toBe(200);
    const messagesPayload = (await messagesRes.json()) as {
      ok: boolean;
      messages: Array<{ role: string; content: string }>;
    };
    expect(messagesPayload.ok).toBe(true);
    expect(messagesPayload.messages.some((m) => m.content === "hello")).toBe(true);

    const sendRes = await fetch(
      `${baseUrl}/api/panel/sessions/${encodeURIComponent(sessionKey)}/send`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "from-panel" }),
      },
    );
    expect(sendRes.status).toBe(200);
    const sendPayload = (await sendRes.json()) as { ok: boolean; text: string };
    expect(sendPayload.ok).toBe(true);
    expect(sendPayload.text).toBe("echo:from-panel");
    expect(calls).toEqual([{ sessionKey, message: "from-panel" }]);

    const deleteRes = await fetch(`${baseUrl}/api/panel/sessions/${encodeURIComponent(sessionKey)}`, {
      method: "DELETE",
    });
    expect(deleteRes.status).toBe(200);
    const deletePayload = (await deleteRes.json()) as { ok: boolean; deleted: boolean };
    expect(deletePayload.ok).toBe(true);
    expect(deletePayload.deleted).toBe(true);

    const afterDelete = await fetch(
      `${baseUrl}/api/panel/sessions/${encodeURIComponent(sessionKey)}/messages?limit=20`,
    );
    const afterDeletePayload = (await afterDelete.json()) as { ok: boolean; messages: unknown[] };
    expect(afterDelete.status).toBe(200);
    expect(afterDeletePayload.ok).toBe(true);
    expect(afterDeletePayload.messages).toHaveLength(0);

    await clearSession(sessionKey);
  });

  it("manages employees and runs employee task", async () => {
    cfg = {
      gateway: { bindHost: "127.0.0.1", webhookToken: null, wsToken: null },
      model: { apiKey: "sk-test" },
      channels: {},
      session: {},
    };
    calls = [];

    const createRes = await fetch(`${baseUrl}/api/panel/employees`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "小夏",
        role: "信息侦察员",
        taskBrief: "先整理今天的重点任务",
      }),
    });
    expect(createRes.status).toBe(200);
    const createPayload = (await createRes.json()) as {
      ok: boolean;
      employee: { id: string; taskBrief: string; sessionKey: string; status: string };
      workflowTemplate: { id: string; steps: string[] };
    };
    expect(createPayload.ok).toBe(true);
    expect(createPayload.employee.status).toBe("idle");
    expect(createPayload.workflowTemplate.id).toContain("workflow");

    const employeeId = createPayload.employee.id;

    const listRes = await fetch(`${baseUrl}/api/panel/employees`);
    expect(listRes.status).toBe(200);
    const listPayload = (await listRes.json()) as {
      ok: boolean;
      employees: Array<{ id: string }>;
    };
    expect(listPayload.ok).toBe(true);
    expect(listPayload.employees.some((e) => e.id === employeeId)).toBe(true);

    const patchRes = await fetch(`${baseUrl}/api/panel/employees/${encodeURIComponent(employeeId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskBrief: "把会议纪要写成 3 条结论" }),
    });
    expect(patchRes.status).toBe(200);
    const patchPayload = (await patchRes.json()) as {
      ok: boolean;
      employee: { taskBrief: string };
    };
    expect(patchPayload.ok).toBe(true);
    expect(patchPayload.employee.taskBrief).toContain("会议纪要");

    const pauseRes = await fetch(`${baseUrl}/api/panel/employees/${encodeURIComponent(employeeId)}/pause`, {
      method: "POST",
    });
    expect(pauseRes.status).toBe(200);
    const pausePayload = (await pauseRes.json()) as { ok: boolean; employee: { status: string } };
    expect(pausePayload.ok).toBe(true);
    expect(pausePayload.employee.status).toBe("paused");

    const resumeRes = await fetch(`${baseUrl}/api/panel/employees/${encodeURIComponent(employeeId)}/resume`, {
      method: "POST",
    });
    expect(resumeRes.status).toBe(200);
    const resumePayload = (await resumeRes.json()) as { ok: boolean; employee: { status: string } };
    expect(resumePayload.ok).toBe(true);
    expect(resumePayload.employee.status).toBe("idle");

    const runRes = await fetch(`${baseUrl}/api/panel/employees/${encodeURIComponent(employeeId)}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "帮我写一版周报提纲" }),
    });
    expect(runRes.status).toBe(200);
    const runPayload = (await runRes.json()) as {
      ok: boolean;
      text: string;
      employee: { status: string; sessionKey: string };
    };
    expect(runPayload.ok).toBe(true);
    expect(runPayload.text).toBe("echo:帮我写一版周报提纲");
    expect(runPayload.employee.status).toBe("idle");

    expect(calls).toEqual([
      {
        sessionKey: runPayload.employee.sessionKey,
        message: "帮我写一版周报提纲",
      },
    ]);

    const logsRes = await fetch(
      `${baseUrl}/api/panel/employees/${encodeURIComponent(employeeId)}/logs?limit=20`,
    );
    expect(logsRes.status).toBe(200);
    const logsPayload = (await logsRes.json()) as {
      ok: boolean;
      logs: Array<{ level: string; message: string }>;
    };
    expect(logsPayload.ok).toBe(true);
    expect(logsPayload.logs.length).toBeGreaterThan(0);
    expect(logsPayload.logs.some((row) => row.message.includes("完成任务"))).toBe(true);
  });

  it("returns overview, doctor snapshot, and event list", async () => {
    cfg = {
      gateway: { bindHost: "127.0.0.1", webhookToken: null, wsToken: null, port: 8765 },
      model: { apiKey: null, baseUrl: "https://api.openai.com/v1" },
      channels: { telegram: {} },
      session: {},
    };

    const overviewRes = await fetch(`${baseUrl}/api/panel/overview`);
    expect(overviewRes.status).toBe(200);
    const overviewPayload = (await overviewRes.json()) as {
      ok: boolean;
      overview: {
        score: number;
        tier: string;
        findings: string[];
        metrics: { sessionsTotal: number; channelsTotal: number };
        missions: Record<string, boolean>;
      };
    };
    expect(overviewPayload.ok).toBe(true);
    expect(overviewPayload.overview.score).toBeGreaterThanOrEqual(0);
    expect(overviewPayload.overview.score).toBeLessThanOrEqual(100);
    expect(overviewPayload.overview.metrics.channelsTotal).toBe(1);
    expect(Array.isArray(overviewPayload.overview.findings)).toBe(true);

    const doctorRes = await fetch(`${baseUrl}/api/panel/doctor`);
    expect(doctorRes.status).toBe(200);
    const doctorPayload = (await doctorRes.json()) as {
      ok: boolean;
      checks: {
        port: { port: number; inUse: boolean };
        model: { apiKeySet: boolean; connectivity: string };
        channels: Array<{ id: string; configured: boolean }>;
      };
      warnings: string[];
    };
    expect(doctorPayload.ok).toBe(true);
    expect(doctorPayload.checks.port.port).toBe(8765);
    expect(doctorPayload.checks.model.apiKeySet).toBe(false);
    expect(Array.isArray(doctorPayload.checks.channels)).toBe(true);
    expect(Array.isArray(doctorPayload.warnings)).toBe(true);

    const eventsRes = await fetch(`${baseUrl}/api/panel/events?limit=20`);
    expect(eventsRes.status).toBe(200);
    const eventsPayload = (await eventsRes.json()) as {
      ok: boolean;
      events: Array<{ path: string; status: number; method: string }>;
    };
    expect(eventsPayload.ok).toBe(true);
    expect(eventsPayload.events.length).toBeGreaterThan(0);
    expect(eventsPayload.events.some((e) => e.path === "/overview")).toBe(true);
    expect(eventsPayload.events.some((e) => e.path === "/doctor")).toBe(true);

    const toolsCallsRes = await fetch(`${baseUrl}/api/panel/tools/calls?limit=10`);
    expect(toolsCallsRes.status).toBe(200);
    const toolsCallsPayload = (await toolsCallsRes.json()) as {
      ok: boolean;
      calls: Array<{ toolName: string; status: string; argsSummary: string[] }>;
    };
    expect(toolsCallsPayload.ok).toBe(true);
    expect(Array.isArray(toolsCallsPayload.calls)).toBe(true);

    const healthRes = await fetch(`${baseUrl}/api/panel/channels/health`);
    expect(healthRes.status).toBe(200);
    const healthPayload = (await healthRes.json()) as {
      ok: boolean;
      channels: Array<{ channelId: string; successRate: number; configOk: boolean }>;
    };
    expect(healthPayload.ok).toBe(true);
    expect(Array.isArray(healthPayload.channels)).toBe(true);
  });

  it("masks sensitive fields in config endpoint", async () => {
    cfg = {
      gateway: { bindHost: "127.0.0.1", webhookToken: "panel-secret", wsToken: "ws-secret" },
      model: { apiKey: "sk-sensitive", baseUrl: "https://api.openai.com/v1" },
      channels: { telegram: { token: "tg-token" } },
      session: {},
    };

    const res = await fetch(`${baseUrl}/api/panel/config`);
    expect(res.status).toBe(200);
    const payload = (await res.json()) as {
      ok: boolean;
      config: {
        gateway?: { webhookToken?: string; wsToken?: string };
        model?: { apiKey?: string };
        channels?: { telegram?: { token?: string } };
      };
    };
    expect(payload.ok).toBe(true);
    expect(payload.config.gateway?.webhookToken).toBe("***");
    expect(payload.config.gateway?.wsToken).toBe("***");
    expect(payload.config.model?.apiKey).toBe("***");
    expect(payload.config.channels?.telegram?.token).toBe("***");
  });
});

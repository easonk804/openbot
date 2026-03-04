import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer as createNetServer } from "node:net";
import path from "node:path";
import type { OpenBotConfig } from "../config/types.js";
import { clearSession, getRecentMessages, listSessionKeys } from "../session/store.js";
import { getPairingStats } from "../security/pairing.js";
import { assessChannelConfig } from "../channels/config-check.js";
import { listChannelHealth } from "../channels/health.js";
import { listProviderHealth } from "../tools/search.js";
import { listRunAudit } from "../tools/run.js";
import {
  createTaskTemplate,
  deleteTaskTemplate,
  executeTaskTemplate,
  getTaskInstance,
  getTaskTemplate,
  listTaskInstances,
  listTaskTemplates,
  registerTaskTemplate,
  updateTaskTemplate,
  type TaskTemplateType,
} from "../tools/templates.js";
import { listToolInvocations } from "../tools/invoke.js";
import {
  appendEmployeeLog,
  completeEmployeeRun,
  createEmployee,
  getEmployee,
  getWorkflowTemplate,
  listEmployeeLogs,
  listEmployees,
  setEmployeeStatus,
  updateEmployee,
} from "../panel/employees.js";

type PanelContext = {
  cfg: OpenBotConfig;
  runAgentForSession: (sessionKey: string, message: string) => Promise<string>;
};

type PanelApiParams = {
  pathname: string;
  req: IncomingMessage;
  res: ServerResponse<IncomingMessage>;
  ctx: PanelContext;
};

const PANEL_PREFIX = "/api/panel";
const MAX_EVENT_LOG = 300;

type PanelEvent = {
  id: number;
  timestamp: number;
  method: string;
  path: string;
  status: number;
  ok: boolean;
  durationMs: number;
  error?: string;
};

let eventSeq = 0;
const panelEvents: PanelEvent[] = [];

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function pushPanelEvent(event: Omit<PanelEvent, "id" | "timestamp">): void {
  panelEvents.push({
    id: ++eventSeq,
    timestamp: Date.now(),
    ...event,
  });
  if (panelEvents.length > MAX_EVENT_LOG) {
    panelEvents.splice(0, panelEvents.length - MAX_EVENT_LOG);
  }
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "localhost" ||
    normalized === "::ffff:127.0.0.1"
  );
}

function isLocalRequest(req: IncomingMessage): boolean {
  const remote = str(req.socket?.remoteAddress);
  return remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
}

function allowInsecureLocalPanel(cfg: OpenBotConfig, req: IncomingMessage): boolean {
  const bindHost = str(cfg.gateway?.bindHost || "127.0.0.1");
  return isLoopbackHost(bindHost) && isLocalRequest(req);
}

function readBearer(authHeader: string): string {
  if (!authHeader.toLowerCase().startsWith("bearer ")) return "";
  return authHeader.slice(7).trim();
}

function readPanelToken(req: IncomingMessage, url: URL): string {
  const auth = str(req.headers.authorization);
  const queryToken = str(url.searchParams.get("token") ?? "");
  return (
    str(req.headers["x-openbot-token"]) ||
    str(req.headers["x-api-key"]) ||
    (auth ? readBearer(auth) : "") ||
    queryToken
  );
}

function getRequiredPanelToken(cfg: OpenBotConfig): string {
  return str(cfg.gateway?.webhookToken || cfg.gateway?.wsToken || process.env.OPENBOT_WEBHOOK_TOKEN);
}

function sendJson(res: ServerResponse<IncomingMessage>, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function isPortInUse(port: number): Promise<boolean> {
  return await new Promise<boolean>((resolve) => {
    const tester = createNetServer();
    tester.once("error", () => resolve(true));
    tester.once("listening", () => {
      tester.close(() => resolve(false));
    });
    tester.listen(port, "127.0.0.1");
  });
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    if (chunks.reduce((n, c) => n + c.length, 0) > 1_000_000) {
      throw new Error("request body too large");
    }
  }
  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function maskSensitive(value: unknown, keyHint = ""): unknown {
  const sensitive = /(token|secret|password|api[-_]?key|authorization)/i.test(keyHint);
  if (typeof value === "string") {
    if (sensitive && value.trim()) return "***";
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => maskSensitive(item));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = maskSensitive(v, k);
    }
    return out;
  }
  return value;
}

function decodeSessionKey(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function computeHealthScore(args: {
  bindHost: string;
  tokenConfigured: boolean;
  modelConfigured: boolean;
  channelsConfigured: number;
  sessionsTotal: number;
  recentFailures: number;
}): {
  score: number;
  tier: "excellent" | "good" | "warning" | "risk";
  findings: string[];
} {
  let score = 100;
  const findings: string[] = [];
  const nonLocal = !isLoopbackHost(args.bindHost);

  if (nonLocal && !args.tokenConfigured) {
    score -= 35;
    findings.push("非本地部署缺少面板鉴权 token");
  }
  if (!args.modelConfigured) {
    score -= 25;
    findings.push("模型 API Key 未配置");
  }
  if (args.channelsConfigured === 0) {
    score -= 8;
    findings.push("未检测到已配置渠道（可忽略于纯本地调试）");
  }
  if (args.sessionsTotal > 200) {
    score -= 10;
    findings.push("会话数量较大，建议定期清理");
  }
  if (args.recentFailures >= 5) {
    score -= 12;
    findings.push("最近失败请求较多，请关注诊断面板");
  } else if (args.recentFailures > 0) {
    score -= 5;
  }

  score = clamp(score, 0, 100);
  const tier = score >= 90 ? "excellent" : score >= 75 ? "good" : score >= 60 ? "warning" : "risk";
  return { score, tier, findings };
}

async function buildOverview(cfg: OpenBotConfig): Promise<{
  score: number;
  tier: "excellent" | "good" | "warning" | "risk";
  findings: string[];
  metrics: {
    employeesTotal: number;
    sessionsTotal: number;
    channelsTotal: number;
    channelsConfigured: number;
    recentFailures: number;
    uptimeSec: number;
  };
  missions: Record<string, boolean>;
}> {
  const bindHost = cfg.gateway?.bindHost ?? "127.0.0.1";
  const tokenConfigured = Boolean(getRequiredPanelToken(cfg));
  const modelConfigured = Boolean(cfg.model?.apiKey || process.env.OPENAI_API_KEY);
  const employeesTotal = listEmployees().length;
  const sessions = await listSessionKeys();
  const channels = Object.entries(cfg.channels ?? {});
  const channelChecks = channels.map(([id, c]) => assessChannelConfig(id, (c as Record<string, unknown>) ?? {}));
  const channelsConfigured = channelChecks.filter((c) => c.configured).length;
  const recentFailures = panelEvents.slice(-30).filter((e) => !e.ok).length;

  const score = computeHealthScore({
    bindHost,
    tokenConfigured,
    modelConfigured,
    channelsConfigured,
    sessionsTotal: sessions.length,
    recentFailures,
  });

  const missions = {
    healthChecked: panelEvents.some((e) => e.path.endsWith("/health") && e.ok),
    configViewed: panelEvents.some((e) => e.path.endsWith("/config") && e.ok),
    doctorRun: panelEvents.some((e) => e.path.endsWith("/doctor") && e.ok),
    sessionMessageSent: panelEvents.some((e) => /\/sessions\/[^/]+\/send$/.test(e.path) && e.ok),
    sessionCleaned: panelEvents.some((e) => /\/sessions\/[^/]+$/.test(e.path) && e.method === "DELETE" && e.ok),
  };

  return {
    score: score.score,
    tier: score.tier,
    findings: score.findings,
    metrics: {
      employeesTotal,
      sessionsTotal: sessions.length,
      channelsTotal: channels.length,
      channelsConfigured,
      recentFailures,
      uptimeSec: Math.floor(process.uptime()),
    },
    missions,
  };
}

async function buildDoctorSnapshot(cfg: OpenBotConfig, checkModel: boolean): Promise<{
  checks: {
    port: { port: number; inUse: boolean };
    model: { apiKeySet: boolean; connectivity: "ok" | "failed" | "skipped"; status?: number; error?: string };
    channels: Array<{ id: string; configured: boolean; reason: string }>;
    pairing: { pending: number; approved: number };
  };
  warnings: string[];
}> {
  const port = cfg.gateway?.port ?? 8765;
  const inUse = await isPortInUse(port);

  const apiKey = str(cfg.model?.apiKey) || str(process.env.OPENAI_API_KEY);
  const modelCheck: {
    apiKeySet: boolean;
    connectivity: "ok" | "failed" | "skipped";
    status?: number;
    error?: string;
  } = {
    apiKeySet: Boolean(apiKey),
    connectivity: "skipped",
  };

  if (checkModel && apiKey) {
    const baseUrl = (cfg.model?.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
    try {
      const res = await fetch(`${baseUrl}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(5000),
      });
      modelCheck.connectivity = res.ok ? "ok" : "failed";
      modelCheck.status = res.status;
      if (!res.ok) {
        modelCheck.error = `HTTP ${res.status}`;
      }
    } catch (err) {
      modelCheck.connectivity = "failed";
      modelCheck.error = (err as Error).message;
    }
  }

  const channelChecks = Object.entries(cfg.channels ?? {}).map(([id, c]) =>
    assessChannelConfig(id, (c as Record<string, unknown>) ?? {}),
  );

  const pairingStorePath =
    cfg.session?.pairingStorePath ?? path.join(process.cwd(), "state", "pairing.json");
  const pairing = await getPairingStats(pairingStorePath);

  const warnings: string[] = [];
  if (!apiKey) warnings.push("Model API key is not set");
  if (channelChecks.some((c) => !c.configured)) warnings.push("Some channels are missing required config");
  if (!inUse) warnings.push("Gateway port appears available (service may not be running on configured port)");
  if (modelCheck.connectivity === "failed") warnings.push("Model connectivity check failed");

  return {
    checks: {
      port: { port, inUse },
      model: modelCheck,
      channels: channelChecks,
      pairing,
    },
    warnings,
  };
}

export async function handlePanelApi({ pathname, req, res, ctx }: PanelApiParams): Promise<boolean> {
  if (!pathname.startsWith(PANEL_PREFIX)) return false;

  const startMs = Date.now();
  const url = new URL(req.url ?? pathname, `http://${req.headers.host ?? "127.0.0.1"}`);
  const route = pathname.slice(PANEL_PREFIX.length) || "/";

  const finish = (status: number, payload: Record<string, unknown>, error?: string): true => {
    sendJson(res, status, payload);
    pushPanelEvent({
      method: req.method ?? "GET",
      path: route,
      status,
      ok: status < 400 && payload.ok !== false,
      durationMs: Date.now() - startMs,
      error,
    });
    return true;
  };

  if (!allowInsecureLocalPanel(ctx.cfg, req)) {
    const requiredToken = getRequiredPanelToken(ctx.cfg);
    if (!requiredToken) {
      return finish(503, {
        ok: false,
        error:
          "panel API requires gateway.webhookToken (or wsToken/OPENBOT_WEBHOOK_TOKEN) when bindHost is non-local",
      });
    }
    const providedToken = readPanelToken(req, url);
    if (!providedToken || providedToken !== requiredToken) {
      return finish(403, { ok: false, error: "forbidden" }, "forbidden");
    }
  }

  if (req.method === "GET" && route === "/health") {
    const bindHost = ctx.cfg.gateway?.bindHost ?? "127.0.0.1";
    const requiredToken = getRequiredPanelToken(ctx.cfg);
    return finish(200, {
      ok: true,
      uptimeSec: Math.floor(process.uptime()),
      gateway: {
        bindHost,
        port: ctx.cfg.gateway?.port ?? 8765,
      },
      security: {
        remotePanelAuth: !isLoopbackHost(bindHost),
        tokenConfigured: Boolean(requiredToken),
      },
      model: {
        configured: Boolean(ctx.cfg.model?.apiKey || process.env.OPENAI_API_KEY),
        baseUrl: ctx.cfg.model?.baseUrl ?? "https://api.openai.com/v1",
      },
    });
  }

  if (req.method === "GET" && route === "/overview") {
    const overview = await buildOverview(ctx.cfg);
    return finish(200, {
      ok: true,
      overview,
    });
  }

  if (req.method === "GET" && route === "/doctor") {
    const checkModel = ["1", "true", "yes"].includes(str(url.searchParams.get("checkModel")));
    const doctor = await buildDoctorSnapshot(ctx.cfg, checkModel);
    return finish(200, {
      ok: true,
      checkModel,
      ...doctor,
    });
  }

  if (req.method === "GET" && route === "/events") {
    const limit = clamp(Number(url.searchParams.get("limit") || 50), 1, 200);
    return finish(200, {
      ok: true,
      events: panelEvents.slice(-limit).reverse(),
    });
  }

  if (req.method === "GET" && route === "/tools/calls") {
    const limit = clamp(Number(url.searchParams.get("limit") || 100), 1, 500);
    return finish(200, {
      ok: true,
      calls: listToolInvocations(limit),
    });
  }

  if (req.method === "GET" && route === "/channels/health") {
    return finish(200, {
      ok: true,
      channels: listChannelHealth(),
    });
  }

  if (req.method === "GET" && route === "/search/health") {
    return finish(200, {
      ok: true,
      providers: listProviderHealth(),
    });
  }

  if (req.method === "GET" && route === "/run/audit") {
    const limit = clamp(Number(url.searchParams.get("limit") || 100), 1, 1000);
    return finish(200, {
      ok: true,
      records: listRunAudit(limit),
    });
  }

  // Task Templates API
  if (req.method === "GET" && route === "/templates") {
    const type = str(url.searchParams.get("type") || "");
    let templates = listTaskTemplates();
    if (type) {
      templates = templates.filter((t) => t.type === type);
    }
    return finish(200, {
      ok: true,
      templates,
    });
  }

  if (req.method === "POST" && route === "/templates") {
    try {
      const body = await readJsonBody(req);
      const type = str(body.type) as TaskTemplateType;
      if (!type) {
        return finish(400, { ok: false, error: "type is required" }, "type is required");
      }
      const template = createTaskTemplate(type, {
        name: str(body.name),
        sessionKey: str(body.sessionKey) || undefined,
        schedule: str(body.schedule) || undefined,
        enabled: typeof body.enabled === "boolean" ? body.enabled : true,
        params: body.params as Record<string, unknown>,
      });
      const id = `tpl-${Date.now()}`;
      registerTaskTemplate(id, template);
      return finish(200, {
        ok: true,
        id,
        template,
      });
    } catch (err) {
      return finish(400, { ok: false, error: String(err) }, String(err));
    }
  }

  const templateMatch = route.match(/^\/templates\/([^/]+)$/);
  if (req.method === "GET" && templateMatch) {
    const templateId = decodeSessionKey(templateMatch[1]!);
    const template = getTaskTemplate(templateId);
    if (!template) {
      return finish(404, { ok: false, error: "template not found" }, "template not found");
    }
    return finish(200, {
      ok: true,
      id: templateId,
      template,
    });
  }

  if (req.method === "PATCH" && templateMatch) {
    try {
      const templateId = decodeSessionKey(templateMatch[1]!);
      const body = await readJsonBody(req);
      const updated = updateTaskTemplate(templateId, {
        name: str(body.name) || undefined,
        sessionKey: str(body.sessionKey) || undefined,
        schedule: str(body.schedule) || undefined,
        enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
        params: body.params as Record<string, unknown>,
      });
      if (!updated) {
        return finish(404, { ok: false, error: "template not found" }, "template not found");
      }
      return finish(200, {
        ok: true,
        id: templateId,
        template: updated,
      });
    } catch (err) {
      return finish(400, { ok: false, error: String(err) }, String(err));
    }
  }

  if (req.method === "DELETE" && templateMatch) {
    const templateId = decodeSessionKey(templateMatch[1]!);
    const deleted = deleteTaskTemplate(templateId);
    if (!deleted) {
      return finish(404, { ok: false, error: "template not found" }, "template not found");
    }
    return finish(200, {
      ok: true,
      id: templateId,
      deleted: true,
    });
  }

  const templateRunMatch = route.match(/^\/templates\/([^/]+)\/run$/);
  if (req.method === "POST" && templateRunMatch) {
    try {
      const templateId = decodeSessionKey(templateRunMatch[1]!);
      const template = getTaskTemplate(templateId);
      if (!template) {
        return finish(404, { ok: false, error: "template not found" }, "template not found");
      }
      if (!template.enabled) {
        return finish(400, { ok: false, error: "template is disabled" }, "template is disabled");
      }

      const instance = await executeTaskTemplate(templateId, async (sessionKey, message) => {
        await ctx.runAgentForSession(sessionKey, message);
      });

      return finish(200, {
        ok: instance.status !== "failed",
        instance,
      });
    } catch (err) {
      return finish(500, { ok: false, error: String(err) }, String(err));
    }
  }

  const templateInstancesMatch = route.match(/^\/templates\/([^/]+)\/instances$/);
  if (req.method === "GET" && templateInstancesMatch) {
    const templateId = decodeSessionKey(templateInstancesMatch[1]!);
    const instances = listTaskInstances(templateId);
    return finish(200, {
      ok: true,
      templateId,
      instances,
    });
  }

  if (req.method === "GET" && route === "/config") {
    return finish(200, {
      ok: true,
      config: maskSensitive(ctx.cfg),
    });
  }

  if (req.method === "GET" && route === "/employees") {
    const status = str(url.searchParams.get("status") || "").toLowerCase();
    const employees = listEmployees();
    const filtered = status ? employees.filter((employee) => employee.status === status) : employees;
    return finish(200, {
      ok: true,
      total: filtered.length,
      workflowTemplate: getWorkflowTemplate(),
      employees: filtered,
    });
  }

  if (req.method === "POST" && route === "/employees") {
    try {
      const body = await readJsonBody(req);
      const employee = createEmployee({
        name: str(body.name),
        role: str(body.role),
        taskBrief: str(body.taskBrief),
      });
      return finish(200, {
        ok: true,
        workflowTemplate: getWorkflowTemplate(),
        employee,
      });
    } catch (err) {
      return finish(400, { ok: false, error: String(err) }, String(err));
    }
  }

  const employeeLogsMatch = route.match(/^\/employees\/([^/]+)\/logs$/);
  if (req.method === "GET" && employeeLogsMatch) {
    const employeeId = decodeSessionKey(employeeLogsMatch[1]!);
    const employee = getEmployee(employeeId);
    if (!employee) {
      return finish(404, { ok: false, error: "employee not found" }, "employee not found");
    }
    const limit = clamp(Number(url.searchParams.get("limit") || 50), 1, 200);
    return finish(200, {
      ok: true,
      employeeId,
      logs: listEmployeeLogs(employeeId, limit),
    });
  }

  const employeePatchMatch = route.match(/^\/employees\/([^/]+)$/);
  if (req.method === "PATCH" && employeePatchMatch) {
    try {
      const employeeId = decodeSessionKey(employeePatchMatch[1]!);
      const body = await readJsonBody(req);
      const enabledRaw = body.enabled;
      let enabled: boolean | undefined;
      if (typeof enabledRaw === "boolean") {
        enabled = enabledRaw;
      } else if (typeof enabledRaw === "string") {
        const normalized = enabledRaw.trim().toLowerCase();
        if (["1", "true", "yes"].includes(normalized)) enabled = true;
        if (["0", "false", "no"].includes(normalized)) enabled = false;
      }

      const updated = updateEmployee(employeeId, {
        name: str(body.name),
        role: str(body.role),
        taskBrief: str(body.taskBrief),
        enabled,
      });
      if (!updated) {
        return finish(404, { ok: false, error: "employee not found" }, "employee not found");
      }
      return finish(200, { ok: true, employee: updated });
    } catch (err) {
      return finish(400, { ok: false, error: String(err) }, String(err));
    }
  }

  const employeePauseMatch = route.match(/^\/employees\/([^/]+)\/pause$/);
  if (req.method === "POST" && employeePauseMatch) {
    const employeeId = decodeSessionKey(employeePauseMatch[1]!);
    const employee = getEmployee(employeeId);
    if (!employee) {
      return finish(404, { ok: false, error: "employee not found" }, "employee not found");
    }
    const next = setEmployeeStatus(employeeId, "paused");
    appendEmployeeLog(employeeId, "info", `${employee.name} 已暂停`);
    return finish(200, { ok: true, employee: next });
  }

  const employeeResumeMatch = route.match(/^\/employees\/([^/]+)\/resume$/);
  if (req.method === "POST" && employeeResumeMatch) {
    const employeeId = decodeSessionKey(employeeResumeMatch[1]!);
    const employee = getEmployee(employeeId);
    if (!employee) {
      return finish(404, { ok: false, error: "employee not found" }, "employee not found");
    }
    if (!employee.enabled) {
      return finish(400, { ok: false, error: "employee is disabled" }, "employee disabled");
    }
    const next = setEmployeeStatus(employeeId, "idle");
    appendEmployeeLog(employeeId, "success", `${employee.name} 继续工作`);
    return finish(200, { ok: true, employee: next });
  }

  const employeeRunMatch = route.match(/^\/employees\/([^/]+)\/run$/);
  if (req.method === "POST" && employeeRunMatch) {
    try {
      const employeeId = decodeSessionKey(employeeRunMatch[1]!);
      const employee = getEmployee(employeeId);
      if (!employee) {
        return finish(404, { ok: false, error: "employee not found" }, "employee not found");
      }
      if (!employee.enabled) {
        return finish(400, { ok: false, error: "employee is disabled" }, "employee disabled");
      }
      if (employee.status === "paused") {
        return finish(400, { ok: false, error: "employee is paused" }, "employee paused");
      }
      if (employee.status === "running") {
        return finish(409, { ok: false, error: "employee is already running" }, "employee running");
      }

      const body = await readJsonBody(req);
      const message = str(body.message) || employee.taskBrief;
      if (!message) {
        return finish(400, { ok: false, error: "message is required" }, "message is required");
      }

      setEmployeeStatus(employeeId, "running");
      appendEmployeeLog(employeeId, "info", `${employee.name} 开始执行任务`);

      try {
        const text = await ctx.runAgentForSession(employee.sessionKey, message);
        const done = completeEmployeeRun(employeeId, text);
        appendEmployeeLog(employeeId, "success", `${employee.name} 完成任务`);
        return finish(200, {
          ok: true,
          employee: done,
          text,
        });
      } catch (err) {
        const msg = String((err as Error).message || err);
        const failed = setEmployeeStatus(employeeId, "error", msg);
        appendEmployeeLog(employeeId, "error", `${employee.name} 任务失败：${msg}`);
        return finish(500, { ok: false, error: msg, employee: failed }, msg);
      }
    } catch (err) {
      return finish(400, { ok: false, error: String(err) }, String(err));
    }
  }

  if (req.method === "GET" && route === "/sessions") {
    const limit = clamp(Number(url.searchParams.get("limit") || 100), 1, 500);
    const query = str(url.searchParams.get("q") || "").toLowerCase();
    const sessions = await listSessionKeys();
    const filtered = query ? sessions.filter((key) => key.toLowerCase().includes(query)) : sessions;
    return finish(200, {
      ok: true,
      total: filtered.length,
      sessions: filtered.slice(0, limit),
    });
  }

  const messagesMatch = route.match(/^\/sessions\/([^/]+)\/messages$/);
  if (req.method === "GET" && messagesMatch) {
    const sessionKey = decodeSessionKey(messagesMatch[1]!);
    const limit = clamp(Number(url.searchParams.get("limit") || 50), 1, 500);
    const messages = await getRecentMessages(sessionKey, limit);
    return finish(200, {
      ok: true,
      sessionKey,
      messages,
    });
  }

  const clearMatch = route.match(/^\/sessions\/([^/]+)$/);
  if (req.method === "DELETE" && clearMatch) {
    const sessionKey = decodeSessionKey(clearMatch[1]!);
    const existing = await listSessionKeys();
    const existed = existing.includes(sessionKey.toLowerCase());
    await clearSession(sessionKey);
    return finish(200, {
      ok: true,
      sessionKey,
      deleted: existed,
    });
  }

  const sendMatch = route.match(/^\/sessions\/([^/]+)\/send$/);
  if (req.method === "POST" && sendMatch) {
    try {
      const sessionKey = decodeSessionKey(sendMatch[1]!);
      const body = await readJsonBody(req);
      const message = str(body.message);
      if (!message) {
        return finish(400, { ok: false, error: "message is required" }, "message is required");
      }
      const text = await ctx.runAgentForSession(sessionKey, message);
      return finish(200, {
        ok: true,
        sessionKey,
        text,
      });
    } catch (err) {
      return finish(400, { ok: false, error: String(err) }, String(err));
    }
  }

  return finish(404, { ok: false, error: `unknown panel route: ${route}` }, "unknown route");
}

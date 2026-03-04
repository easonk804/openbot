import type { IncomingMessage, ServerResponse } from "node:http";
import type { OpenBotConfig } from "../config/types.js";
import type { InboundMessage } from "../channels/base.js";
import { getAdapter } from "../channels/manager.js";

export type WebhookIngressParams = {
  pathname: string;
  req: IncomingMessage;
  res: ServerResponse<IncomingMessage>;
  cfg: OpenBotConfig;
  onAutomationTrigger?: (payload: {
    sessionKey: string;
    message: string;
    channelId?: string;
  }) => Promise<{ ok: boolean; text?: string; error?: string }>;
};

export type WebhookHandler = (params: WebhookIngressParams) => Promise<boolean>;

const webhookHandlers = new Map<string, WebhookHandler>();
const inboundDedup = new Map<string, number>();
const DEDUP_TTL_MS = 10 * 60 * 1000;

function normalizePath(pathname: string): string {
  return pathname.trim().toLowerCase();
}

export function pickLineText(body: unknown): InboundMessage[] {
  const root = asRecord(body);
  const events = Array.isArray(root.events) ? root.events : [];
  const out: InboundMessage[] = [];

  for (const event of events) {
    const e = asRecord(event);
    const message = asRecord(e.message);
    if (str(message.type).toLowerCase() !== "text") continue;

    const source = asRecord(e.source);
    const groupId = str(source.groupId);
    const roomId = str(source.roomId);
    const userId = str(source.userId);
    const peer = groupId || roomId || userId;
    if (!peer) continue;

    const peerKind: "dm" | "group" = groupId || roomId ? "group" : "dm";
    const text = str(message.text);
    if (!text) continue;

    out.push({
      channelId: "line",
      peer,
      peerKind,
      body: text,
      id: str(e.webhookEventId || message.id),
      timestamp: Number(e.timestamp) || Date.now(),
    });
  }

  return out;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk.toString("utf-8");
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function getSearchParam(req: IncomingMessage, key: string): string {
  const host = req.headers.host ?? "127.0.0.1";
  const value = new URL(req.url ?? "", `http://${host}`).searchParams.get(key) ?? "";
  return String(value).trim();
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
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
  return (
    remote === "127.0.0.1" ||
    remote === "::1" ||
    remote === "::ffff:127.0.0.1"
  );
}

function allowInsecureLocalWebhook(cfg: OpenBotConfig, req: IncomingMessage): boolean {
  const bindHost = str(cfg.gateway?.bindHost || "127.0.0.1");
  return isLoopbackHost(bindHost) && isLocalRequest(req);
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

function readBearer(req: IncomingMessage): string {
  const auth = str(req.headers.authorization);
  if (!auth.toLowerCase().startsWith("bearer ")) return "";
  return auth.slice(7).trim();
}

function readHeaderToken(req: IncomingMessage): string {
  return (
    str(req.headers["x-verify-token"]) ||
    str(req.headers["x-openbot-token"]) ||
    str(req.headers["x-api-key"]) ||
    readBearer(req)
  );
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const raw = await readBody(req);
  return raw.trim() ? (JSON.parse(raw) as unknown) : {};
}

function readBodyToken(payload: unknown): string {
  const body = asRecord(payload);
  return str(body.token || body.verifyToken || body.secret || body.webhookToken);
}

function isVerified(verifyToken: string, req: IncomingMessage, payload?: unknown): boolean {
  if (!verifyToken) return true;
  const candidates = [
    getSearchParam(req, "token"),
    getSearchParam(req, "verify_token"),
    readHeaderToken(req),
    readBodyToken(payload),
  ].filter(Boolean);
  return candidates.includes(verifyToken);
}

function pushInbound(channelId: string, messages: InboundMessage[]): void {
  const adapter = getAdapter(channelId) as {
    pushInbound?: (msg: InboundMessage) => void;
  } | undefined;
  for (const inbound of messages) {
    if (shouldSkipInbound(inbound)) continue;
    adapter?.pushInbound?.(inbound);
  }
}

function shouldSkipInbound(msg: InboundMessage): boolean {
  const now = Date.now();
  for (const [key, ts] of inboundDedup) {
    if (now - ts > DEDUP_TTL_MS) inboundDedup.delete(key);
  }

  const dedupId = str(msg.id);
  if (!dedupId) return false;
  const key = `${msg.channelId}:${dedupId}`;
  if (inboundDedup.has(key)) return true;
  inboundDedup.set(key, now);
  return false;
}

export function pickWhatsAppText(body: unknown): InboundMessage[] {
  const root = body as {
    entry?: Array<{
      changes?: Array<{
        value?: {
          messages?: Array<{
            from?: string;
            id?: string;
            timestamp?: string;
            text?: { body?: string };
            type?: string;
          }>;
        };
      }>;
    }>;
  };

  const out: InboundMessage[] = [];
  for (const entry of root.entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const msg of change.value?.messages ?? []) {
        if (msg.type !== "text") continue;
        const text = msg.text?.body ?? "";
        const peer = (msg.from ?? "").trim();
        if (!peer || !text.trim()) continue;
        out.push({
          channelId: "whatsapp",
          peer,
          peerKind: "dm",
          body: text,
          id: msg.id,
          timestamp: msg.timestamp ? Number(msg.timestamp) * 1000 : Date.now(),
        });
      }
    }
  }
  return out;
}

export function pickGoogleChatText(body: unknown): InboundMessage[] {
  const root = asRecord(body);
  const message = asRecord(root.message);
  const sender = asRecord(message.sender);
  const space = asRecord(root.space);
  const thread = asRecord(message.thread);
  const text = str(message.argumentText || message.text);
  const peer = str(space.name || sender.name || thread.name);
  if (!text || !peer) return [];
  const kind = str(space.type).toUpperCase() === "DM" ? "dm" : "group";
  return [
    {
      channelId: "googlechat",
      peer,
      peerKind: kind,
      body: text,
      id: str(message.name),
      timestamp: Date.now(),
    },
  ];
}

export function pickTeamsText(body: unknown): InboundMessage[] {
  const root = asRecord(body);
  const text = str(root.text);
  const from = asRecord(root.from);
  const conv = asRecord(root.conversation);
  const peer = str(conv.id || from.id);
  if (!text || !peer) return [];
  const kind = str(conv.conversationType).toLowerCase() === "personal" ? "dm" : "group";
  return [
    {
      channelId: "teams",
      peer,
      peerKind: kind,
      body: text,
      id: str(root.id),
      timestamp: Date.now(),
    },
  ];
}

export function pickMatrixText(body: unknown): InboundMessage[] {
  const root = asRecord(body);
  const content = asRecord(root.content);
  const text = str(content.body || root.text);
  const peer = str(root.room_id || root.sender);
  if (!text || !peer) return [];
  const kind = root.is_direct === true ? "dm" : "group";
  return [
    {
      channelId: "matrix",
      peer,
      peerKind: kind,
      body: text,
      id: str(root.event_id),
      timestamp: Date.now(),
    },
  ];
}

export function pickFeishuText(body: unknown): InboundMessage[] {
  const root = asRecord(body);
  const event = asRecord(root.event);
  const message = asRecord(event.message);
  const sender = asRecord(event.sender);
  const messageContent = asRecord(message.content);

  const text = str(messageContent.text || message.text);
  const chatType = str(message.chat_type || event.chat_type);
  const openChatId = str(message.chat_id || event.open_chat_id);
  const senderId = asRecord(sender.sender_id);
  const openId = str(senderId.open_id || sender.open_id);

  if (!text) return [];
  const peer = openChatId || openId;
  if (!peer) return [];

  const kind = chatType === "p2p" ? "dm" : "group";
  const header = asRecord(root.header);
  const messageId = str(message.message_id || header.event_id || event.message_id);

  return [
    {
      channelId: "feishu",
      peer,
      peerKind: kind,
      body: text,
      id: messageId,
      timestamp: Date.now(),
    },
  ];
}

export function pickSignalText(body: unknown): InboundMessage[] {
  const root = asRecord(body);
  const envelope = asRecord(root.envelope);
  const dataMessage = asRecord(envelope.dataMessage);
  const groupInfo = asRecord(dataMessage.groupInfo);
  const text = str(dataMessage.message || root.message);
  const peer = str(groupInfo.groupId || envelope.source);
  if (!text || !peer) return [];
  const kind = groupInfo.groupId ? "group" : "dm";
  return [
    {
      channelId: "signal",
      peer,
      peerKind: kind,
      body: text,
      id: str(envelope.timestamp),
      timestamp: envelope.timestamp ? Number(envelope.timestamp) : Date.now(),
    },
  ];
}

async function handleWhatsAppWebhook({ req, res, cfg }: WebhookIngressParams): Promise<boolean> {
  const waCfg = (cfg.channels?.whatsapp ?? {}) as Record<string, unknown>;
  const verifyToken = String(waCfg.verifyToken ?? process.env.WHATSAPP_VERIFY_TOKEN ?? "").trim();

  if (req.method === "GET") {
    const challenge = getSearchParam(req, "hub.challenge");
    const token = getSearchParam(req, "hub.verify_token");
    if (!verifyToken || token !== verifyToken) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("forbidden");
      return true;
    }
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end(challenge || "ok");
    return true;
  }

  if (req.method === "POST") {
    try {
      const payload = await readJsonBody(req);
      pushInbound("whatsapp", pickWhatsAppText(payload));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return true;
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: String(err) }));
      return true;
    }
  }

  res.writeHead(405, { "Content-Type": "text/plain" });
  res.end("Method not allowed");
  return true;
}

async function handleJsonWebhook(params: {
  cfg: OpenBotConfig;
  req: IncomingMessage;
  res: ServerResponse<IncomingMessage>;
  channelId: "googlechat" | "teams" | "matrix" | "signal" | "line" | "feishu";
  verifyEnvName: string;
  pick: (body: unknown) => InboundMessage[];
}): Promise<boolean> {
  const { cfg, req, res, channelId, verifyEnvName, pick } = params;
  if (req.method !== "POST") {
    res.writeHead(405, { "Content-Type": "text/plain" });
    res.end("Method not allowed");
    return true;
  }

  try {
    const payload = await readJsonBody(req);
    const channelCfg = asRecord(cfg.channels?.[channelId]);
    const verifyToken = str(channelCfg.verifyToken || process.env[verifyEnvName]);
    if (!verifyToken && !allowInsecureLocalWebhook(cfg, req)) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: false,
          error: `${channelId} webhook verifyToken is required for non-local bindHost`,
        }),
      );
      return true;
    }
    if (!isVerified(verifyToken, req, payload)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "forbidden" }));
      return true;
    }

    pushInbound(channelId, pick(payload));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return true;
  } catch (err) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: String(err) }));
    return true;
  }
}

async function handleGoogleChatWebhook(params: WebhookIngressParams): Promise<boolean> {
  return await handleJsonWebhook({
    cfg: params.cfg,
    req: params.req,
    res: params.res,
    channelId: "googlechat",
    verifyEnvName: "GOOGLECHAT_VERIFY_TOKEN",
    pick: pickGoogleChatText,
  });
}

async function handleTeamsWebhook(params: WebhookIngressParams): Promise<boolean> {
  return await handleJsonWebhook({
    cfg: params.cfg,
    req: params.req,
    res: params.res,
    channelId: "teams",
    verifyEnvName: "TEAMS_VERIFY_TOKEN",
    pick: pickTeamsText,
  });
}

async function handleMatrixWebhook(params: WebhookIngressParams): Promise<boolean> {
  return await handleJsonWebhook({
    cfg: params.cfg,
    req: params.req,
    res: params.res,
    channelId: "matrix",
    verifyEnvName: "MATRIX_VERIFY_TOKEN",
    pick: pickMatrixText,
  });
}

async function handleSignalWebhook(params: WebhookIngressParams): Promise<boolean> {
  return await handleJsonWebhook({
    cfg: params.cfg,
    req: params.req,
    res: params.res,
    channelId: "signal",
    verifyEnvName: "SIGNAL_VERIFY_TOKEN",
    pick: pickSignalText,
  });
}

async function handleLineWebhook(params: WebhookIngressParams): Promise<boolean> {
  return await handleJsonWebhook({
    cfg: params.cfg,
    req: params.req,
    res: params.res,
    channelId: "line",
    verifyEnvName: "LINE_VERIFY_TOKEN",
    pick: pickLineText,
  });
}

async function handleFeishuWebhook(params: WebhookIngressParams): Promise<boolean> {
  return await handleJsonWebhook({
    cfg: params.cfg,
    req: params.req,
    res: params.res,
    channelId: "feishu",
    verifyEnvName: "FEISHU_VERIFY_TOKEN",
    pick: pickFeishuText,
  });
}

async function handleAgentWebhook(params: WebhookIngressParams): Promise<boolean> {
  const { cfg, req, res, onAutomationTrigger } = params;
  if (req.method !== "POST") {
    res.writeHead(405, { "Content-Type": "text/plain" });
    res.end("Method not allowed");
    return true;
  }

  try {
    const payload = asRecord(await readJsonBody(req));
    const webhookToken = str(
      cfg.gateway?.webhookToken || cfg.gateway?.wsToken || process.env.OPENBOT_WEBHOOK_TOKEN,
    );
    if (!webhookToken && !allowInsecureLocalWebhook(cfg, req)) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: false,
          error: "gateway.webhookToken (or wsToken/OPENBOT_WEBHOOK_TOKEN) is required for non-local /webhook/agent",
        }),
      );
      return true;
    }
    if (!isVerified(webhookToken, req, payload)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "forbidden" }));
      return true;
    }

    const sessionKey = str(payload.sessionKey);
    const message = str(payload.message || payload.text);
    const channelId = str(payload.channelId) || undefined;
    if (!sessionKey || !message) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "sessionKey and message are required" }));
      return true;
    }
    if (!onAutomationTrigger) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "automation trigger unavailable" }));
      return true;
    }

    const result = await onAutomationTrigger({ sessionKey, message, channelId });
    res.writeHead(result.ok ? 200 : 500, { "Content-Type": "application/json" });
    res.end(JSON.stringify(result));
    return true;
  } catch (err) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: String(err) }));
    return true;
  }
}

export function registerWebhookHandler(pathname: string, handler: WebhookHandler): void {
  const key = normalizePath(pathname);
  if (!key) return;
  webhookHandlers.set(key, handler);
}

export function registerBuiltinWebhookHandlers(): void {
  if (!webhookHandlers.has("/webhook/whatsapp")) {
    registerWebhookHandler("/webhook/whatsapp", handleWhatsAppWebhook);
  }
  if (!webhookHandlers.has("/webhook/googlechat")) {
    registerWebhookHandler("/webhook/googlechat", handleGoogleChatWebhook);
  }
  if (!webhookHandlers.has("/webhook/teams")) {
    registerWebhookHandler("/webhook/teams", handleTeamsWebhook);
  }
  if (!webhookHandlers.has("/webhook/matrix")) {
    registerWebhookHandler("/webhook/matrix", handleMatrixWebhook);
  }
  if (!webhookHandlers.has("/webhook/signal")) {
    registerWebhookHandler("/webhook/signal", handleSignalWebhook);
  }
  if (!webhookHandlers.has("/webhook/line")) {
    registerWebhookHandler("/webhook/line", handleLineWebhook);
  }
  if (!webhookHandlers.has("/webhook/feishu")) {
    registerWebhookHandler("/webhook/feishu", handleFeishuWebhook);
  }
  if (!webhookHandlers.has("/webhook/agent")) {
    registerWebhookHandler("/webhook/agent", handleAgentWebhook);
  }
}

export async function handleWebhookIngress(params: WebhookIngressParams): Promise<boolean> {
  const key = normalizePath(params.pathname);
  const handler = webhookHandlers.get(key);
  if (!handler) return false;
  return await handler(params);
}

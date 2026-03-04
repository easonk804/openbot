import { getRecentMessages, listSessionKeys } from "../session/store.js";
import type { ToolContext, ToolDef } from "./index.js";

type ScheduleAgentRun = (sessionKey: string, msg: string) => Promise<void> | void;

function getScheduler(ctx: ToolContext): ScheduleAgentRun | null {
  const fn = (ctx as { scheduleAgentRun?: unknown }).scheduleAgentRun;
  return typeof fn === "function" ? (fn as ScheduleAgentRun) : null;
}

function readSessionsDir(params: Record<string, unknown>): string | undefined {
  const value = params.sessionsDir;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export const sessionsListTool: ToolDef = {
  name: "sessions_list",
  schema: {
    name: "sessions_list",
    description: "List known session keys in local session store",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Maximum sessions to return" },
        sessionsDir: { type: "string", description: "Optional sessions directory override" },
      },
    },
  },
  async handler(_ctx, params) {
    const limit = Math.min(Math.max(Number(params.limit) || 100, 1), 500);
    const sessionsDir = readSessionsDir(params);
    const sessions = await listSessionKeys(sessionsDir ? { sessionsDir } : undefined);
    return {
      sessions: sessions.slice(0, limit),
      total: sessions.length,
    };
  },
};

export const sessionsHistoryTool: ToolDef = {
  name: "sessions_history",
  schema: {
    name: "sessions_history",
    description: "Read recent history for a target session",
    parameters: {
      type: "object",
      properties: {
        sessionKey: { type: "string", description: "Target session key" },
        limit: { type: "number", description: "Number of messages to read" },
        sessionsDir: { type: "string", description: "Optional sessions directory override" },
      },
    },
  },
  async handler(ctx, params) {
    const sessionKey = String(params.sessionKey ?? "").trim() || ctx.sessionKey;
    const limit = Math.min(Math.max(Number(params.limit) || 30, 1), 300);
    const sessionsDir = readSessionsDir(params);
    const messages = await getRecentMessages(
      sessionKey,
      limit,
      sessionsDir ? { sessionsDir } : undefined,
    );
    return {
      sessionKey,
      messages: messages.map((m) => ({ role: m.role, content: m.content, timestamp: m.timestamp })),
    };
  },
};

export const sessionsSendTool: ToolDef = {
  name: "sessions_send",
  schema: {
    name: "sessions_send",
    description: "Send a message to another session via scheduler",
    parameters: {
      type: "object",
      properties: {
        sessionKey: { type: "string", description: "Target session key" },
        message: { type: "string", description: "Message to send" },
      },
      required: ["sessionKey", "message"],
    },
  },
  async handler(ctx, params) {
    const sessionKey = String(params.sessionKey ?? "").trim();
    const message = String(params.message ?? "").trim();
    if (!sessionKey || !message) {
      return { error: "sessionKey and message are required" };
    }
    const scheduler = getScheduler(ctx);
    if (!scheduler) {
      return { error: "scheduleAgentRun is unavailable in this runtime context" };
    }
    await scheduler(sessionKey, message);
    return { ok: true, sessionKey, queued: true };
  },
};

export const sessionsTools: ToolDef[] = [
  sessionsListTool,
  sessionsHistoryTool,
  sessionsSendTool,
];

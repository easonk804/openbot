/**
 * Tool invocation: convert schema to OpenAI format, invoke handler.
 */

import type { ToolDef, ToolContext } from "./index.js";
import { findTool, getTools } from "./index.js";

export type ToolInvocationRecord = {
  id: number;
  timestamp: number;
  toolName: string;
  sessionKey: string;
  status: "ok" | "error" | "missing";
  durationMs: number;
  argsSummary: string[];
  error?: string;
};

const MAX_INVOCATION_LOG = 500;
let invocationSeq = 0;
const invocationLogs: ToolInvocationRecord[] = [];

function summarizeArgs(args: Record<string, unknown>): string[] {
  return Object.entries(args)
    .slice(0, 8)
    .map(([key, value]) => {
      if (value === null || value === undefined) return `${key}=null`;
      if (typeof value === "string") {
        const trimmed = value.trim();
        const clipped = trimmed.length > 40 ? `${trimmed.slice(0, 40)}...` : trimmed;
        return `${key}="${clipped}"`;
      }
      if (typeof value === "number" || typeof value === "boolean") return `${key}=${String(value)}`;
      if (Array.isArray(value)) return `${key}=[${value.length}]`;
      return `${key}={...}`;
    });
}

function pushInvocationLog(entry: Omit<ToolInvocationRecord, "id" | "timestamp">): void {
  invocationLogs.push({
    id: ++invocationSeq,
    timestamp: Date.now(),
    ...entry,
  });
  if (invocationLogs.length > MAX_INVOCATION_LOG) {
    invocationLogs.splice(0, invocationLogs.length - MAX_INVOCATION_LOG);
  }
}

export function toolsToOpenAI(tools: ToolDef[]): Array<{ type: "function"; function: { name: string; description?: string; parameters?: object } }> {
  return tools.map((t) => ({
    type: "function" as const,
    function: {
      name: t.name,
      description: t.schema.description ?? "",
      parameters: (t.schema.parameters as object) ?? { type: "object", properties: {} },
    },
  }));
}

export async function invokeTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<unknown> {
  const startedAt = Date.now();
  const argsSummary = summarizeArgs(args);
  const sessionKey = String(ctx.sessionKey ?? "");
  const tool = findTool(name);
  if (!tool) {
    pushInvocationLog({
      toolName: name,
      sessionKey,
      status: "missing",
      durationMs: Date.now() - startedAt,
      argsSummary,
      error: `Unknown tool: ${name}`,
    });
    return { error: `Unknown tool: ${name}` };
  }
  try {
    const result = await tool.handler(ctx, args);
    pushInvocationLog({
      toolName: name,
      sessionKey,
      status: "ok",
      durationMs: Date.now() - startedAt,
      argsSummary,
    });
    return result;
  } catch (err) {
    pushInvocationLog({
      toolName: name,
      sessionKey,
      status: "error",
      durationMs: Date.now() - startedAt,
      argsSummary,
      error: String(err),
    });
    return { error: String(err) };
  }
}

export function getToolsForAgent(): ToolDef[] {
  return getTools();
}

export function listToolInvocations(limit = 100): ToolInvocationRecord[] {
  const max = Number.isFinite(limit) ? Math.max(1, Math.min(Math.floor(limit), 500)) : 100;
  return invocationLogs.slice(-max).reverse();
}

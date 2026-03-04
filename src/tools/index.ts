/**
 * Tool registry and core tools (execution doc §4.5).
 */

export type ToolSchema = {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
};

export type ToolContext = {
  sessionKey: string;
  channelId?: string;
  [k: string]: unknown;
};

export type ToolRiskLevel = "low" | "medium" | "high";

export type ToolPolicy = {
  riskLevel?: ToolRiskLevel;
  timeoutMs?: number;
  concurrency?: number;
  requiresApproval?: boolean;
};

export type ToolDef = {
  name: string;
  schema: ToolSchema;
  policy?: ToolPolicy;
  handler(ctx: ToolContext, params: Record<string, unknown>): Promise<unknown>;
};

const registry: ToolDef[] = [];

export function registerTool(tool: ToolDef): void {
  if (registry.some((t) => t.name === tool.name)) return;
  registry.push(tool);
}

export function getTools(): ToolDef[] {
  return [...registry];
}

export function findTool(name: string): ToolDef | undefined {
  return registry.find((t) => t.name === name);
}

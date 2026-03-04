/**
 * Task templates: automated workflow templates for recurring tasks.
 * Supports daily report fetching, competitor tracking, alert summaries.
 */

import type { ToolContext } from "./index.js";

export type TaskTemplateType = "daily-report" | "competitor-track" | "alert-summary" | "custom";

export type TaskTemplateConfig = {
  name: string;
  type: TaskTemplateType;
  enabled: boolean;
  schedule?: string; // cron expression
  sessionKey: string;
  params: Record<string, unknown>;
  createdAt: number;
  lastRunAt?: number;
  lastResult?: {
    success: boolean;
    summary: string;
    timestamp: number;
  };
};

export type TaskInstance = {
  id: string;
  templateId: string;
  status: "pending" | "running" | "completed" | "failed";
  startedAt: number;
  completedAt?: number;
  result?: string;
  error?: string;
};

const templates = new Map<string, TaskTemplateConfig>();
const instances = new Map<string, TaskInstance>();
let instanceSeq = 0;

// Predefined task template presets
const TEMPLATE_PRESETS: Record<TaskTemplateType, Partial<TaskTemplateConfig>> = {
  "daily-report": {
    name: "日报抓取",
    params: {
      sources: ["news", "github-trending"],
      keywords: [],
      maxItems: 10,
      format: "summary",
    },
  },
  "competitor-track": {
    name: "竞品追踪",
    params: {
      competitors: [],
      trackFields: ["pricing", "features", "releases"],
      sources: ["website", "blog", "github"],
      notifyOnChange: true,
    },
  },
  "alert-summary": {
    name: "告警摘要",
    params: {
      severity: ["error", "warning"],
      timeWindow: "1h",
      groupBy: "service",
      maxAlerts: 20,
    },
  },
  "custom": {
    name: "自定义任务",
    params: {},
  },
};

export function createTaskTemplate(
  type: TaskTemplateType,
  overrides: Partial<TaskTemplateConfig> = {},
): TaskTemplateConfig {
  const preset = TEMPLATE_PRESETS[type];
  const template: TaskTemplateConfig = {
    ...preset,
    ...overrides,
    name: overrides.name || preset.name || "未命名任务",
    type,
    enabled: overrides.enabled ?? true,
    sessionKey: overrides.sessionKey || "agent:main:default",
    params: { ...preset.params, ...overrides.params },
    createdAt: Date.now(),
  };
  return template;
}

export function registerTaskTemplate(id: string, template: TaskTemplateConfig): void {
  templates.set(id, { ...template });
}

export function getTaskTemplate(id: string): TaskTemplateConfig | undefined {
  return templates.get(id);
}

export function listTaskTemplates(): Array<{ id: string } & TaskTemplateConfig> {
  return Array.from(templates.entries())
    .map(([id, t]) => ({ id, ...t }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function deleteTaskTemplate(id: string): boolean {
  return templates.delete(id);
}

export function updateTaskTemplate(
  id: string,
  updates: Partial<TaskTemplateConfig>,
): TaskTemplateConfig | undefined {
  const existing = templates.get(id);
  if (!existing) return undefined;
  const updated = { ...existing, ...updates, params: { ...existing.params, ...updates.params } };
  templates.set(id, updated);
  return updated;
}

// Task execution
export async function executeTaskTemplate(
  templateId: string,
  scheduleAgentRun: (sessionKey: string, message: string) => Promise<void>,
): Promise<TaskInstance> {
  const template = templates.get(templateId);
  if (!template) {
    throw new Error(`Task template not found: ${templateId}`);
  }

  const instanceId = `${templateId}-${++instanceSeq}`;
  const instance: TaskInstance = {
    id: instanceId,
    templateId,
    status: "running",
    startedAt: Date.now(),
  };
  instances.set(instanceId, instance);

  try {
    const prompt = buildTaskPrompt(template);
    await scheduleAgentRun(template.sessionKey, prompt);

    instance.status = "completed";
    instance.completedAt = Date.now();
    instance.result = "Task scheduled for execution";

    // Update template last run info
    template.lastRunAt = Date.now();
    template.lastResult = {
      success: true,
      summary: `Task executed at ${new Date().toISOString()}`,
      timestamp: Date.now(),
    };
  } catch (err) {
    instance.status = "failed";
    instance.completedAt = Date.now();
    instance.error = String((err as Error).message || err);

    template.lastResult = {
      success: false,
      summary: `Failed: ${instance.error}`,
      timestamp: Date.now(),
    };
  }

  return instance;
}

function buildTaskPrompt(template: TaskTemplateConfig): string {
  const { type, params } = template;

  switch (type) {
    case "daily-report": {
      const sources = (params.sources as string[]) || ["news"];
      const keywords = (params.keywords as string[]) || [];
      const maxItems = (params.maxItems as number) || 10;
      return `请帮我生成一份日报摘要。信息来源：${sources.join(", ")}。` +
        (keywords.length > 0 ? ` 关注关键词：${keywords.join(", ")}。` : "") +
        ` 最多包含 ${maxItems} 条重要信息。请用中文总结要点。`;
    }

    case "competitor-track": {
      const competitors = (params.competitors as string[]) || [];
      const trackFields = (params.trackFields as string[]) || ["releases"];
      return `请追踪竞品动态。目标竞品：${competitors.join(", ") || "未指定"}。` +
        ` 追踪维度：${trackFields.join(", ")}。` +
        " 请对比上次记录，标出变化点。";
    }

    case "alert-summary": {
      const severity = (params.severity as string[]) || ["error"];
      const timeWindow = (params.timeWindow as string) || "1h";
      const maxAlerts = (params.maxAlerts as number) || 20;
      return `请汇总最近 ${timeWindow} 的告警信息。` +
        ` 严重级别：${severity.join(", ")}。` +
        ` 最多 ${maxAlerts} 条。请按服务分组，给出关键问题摘要。`;
    }

    default:
      return params.prompt as string || "请执行自定义任务。";
  }
}

export function getTaskInstance(id: string): TaskInstance | undefined {
  return instances.get(id);
}

export function listTaskInstances(templateId?: string): TaskInstance[] {
  const all = Array.from(instances.values());
  if (templateId) {
    return all.filter((i) => i.templateId === templateId);
  }
  return all.sort((a, b) => b.startedAt - a.startedAt);
}

export function clearTaskInstances(): void {
  instances.clear();
  instanceSeq = 0;
}

// Integration with cron tool
export function buildCronExpression(template: TaskTemplateConfig): string | undefined {
  if (template.schedule) return template.schedule;

  // Default schedules based on type
  switch (template.type) {
    case "daily-report":
      return "0 9 * * *"; // 9 AM daily
    case "competitor-track":
      return "0 10 * * 1"; // 10 AM Monday
    case "alert-summary":
      return "0 * * * *"; // Every hour
    default:
      return undefined;
  }
}

/**
 * Cron tool: register/cancel scheduled tasks. Execution doc §4.5.
 * When triggered, calls ctx.scheduleAgentRun(sessionKey, message) if provided.
 */

import type { ToolDef } from "./index.js";

const jobs = new Map<string, { stop: () => void }>();

export const cronTool: ToolDef = {
  name: "cron",
  schema: {
    name: "cron",
    description: "Register or cancel a cron job. Schedule: cron expression (e.g. '0 * * * *' = hourly)",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["register", "cancel"] },
        id: { type: "string" },
        schedule: { type: "string" },
        message: { type: "string" },
      },
    },
  },
  async handler(ctx, params) {
    const action = String(params.action ?? "").toLowerCase();
    const id = String(params.id ?? "").trim();
    if (!id) return { error: "id required" };
    if (action === "cancel") {
      const job = jobs.get(id);
      if (job) {
        job.stop();
        jobs.delete(id);
        return { ok: true, action: "cancelled", id };
      }
      return { ok: true, action: "not_found", id };
    }
    if (action === "register") {
      const schedule = String(params.schedule ?? "0 * * * *").trim();
      const message = String(params.message ?? "Cron triggered").trim();
      const { Cron } = await import("croner");
      const sessionKey = ctx.sessionKey;
      const scheduleRun = (ctx as { scheduleAgentRun?: (sk: string, msg: string) => void }).scheduleAgentRun;
      const job = new Cron(schedule, () => {
        scheduleRun?.(sessionKey, message);
      });
      jobs.set(id, { stop: () => job.stop() });
      return { ok: true, action: "registered", id, schedule };
    }
    return { error: "action must be register or cancel" };
  },
};

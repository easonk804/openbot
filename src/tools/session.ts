/**
 * Session tool: read history, simple operations (execution doc §4.5).
 */

import { getRecentMessages } from "../session/store.js";
import type { ToolDef } from "./index.js";

export const sessionTool: ToolDef = {
  name: "session",
  schema: {
    name: "session",
    description: "Read recent session history or get summary",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["getRecent"] },
        limit: { type: "number" },
      },
    },
  },
  async handler(ctx, params) {
    const limit = Math.min(Number(params.limit) || 20, 100);
    const messages = await getRecentMessages(ctx.sessionKey, limit);
    return {
      action: (params.action as string) || "getRecent",
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    };
  },
};

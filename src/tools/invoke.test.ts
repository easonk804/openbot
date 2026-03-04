import { describe, it, expect, beforeAll } from "vitest";
import { registerTool, getTools } from "./index.js";
import { sessionTool } from "./session.js";
import { toolsToOpenAI, invokeTool, listToolInvocations } from "./invoke.js";

const testTool = {
  name: "test_tool",
  schema: { name: "test_tool", description: "A test", parameters: { type: "object" } },
  handler: async (_ctx: unknown, params: Record<string, unknown>) => ({ echoed: params.input }),
};

describe("tools", () => {
  beforeAll(() => {
    registerTool(sessionTool);
    registerTool(testTool as import("./index.js").ToolDef);
  });

  it("toolsToOpenAI converts schema", () => {
    const openai = toolsToOpenAI([testTool as any]);
    expect(openai).toHaveLength(1);
    expect(openai[0]?.type).toBe("function");
    expect(openai[0]?.function?.name).toBe("test_tool");
  });

  it("invokeTool returns error for unknown tool", async () => {
    const r = await invokeTool("unknown_tool", {}, { sessionKey: "x" });
    expect(r).toEqual({ error: "Unknown tool: unknown_tool" });
  });

  it("invokeTool invokes session tool", async () => {
    const r = await invokeTool("session", { limit: 5 }, { sessionKey: "agent:main:test" });
    expect(r).toHaveProperty("action");
    expect(r).toHaveProperty("messages");
    expect(Array.isArray((r as { messages?: unknown[] }).messages)).toBe(true);
  });

  it("records invocation logs", async () => {
    await invokeTool("test_tool", { input: "hello" }, { sessionKey: "agent:main:test-log" });
    const logs = listToolInvocations(5);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs[0]).toMatchObject({
      toolName: "test_tool",
      sessionKey: "agent:main:test-log",
      status: "ok",
    });
    expect(Array.isArray(logs[0]?.argsSummary)).toBe(true);
  });
});

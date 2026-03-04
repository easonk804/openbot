import { describe, expect, it, beforeEach } from "vitest";
import {
  createTaskTemplate,
  deleteTaskTemplate,
  executeTaskTemplate,
  getTaskTemplate,
  listTaskInstances,
  listTaskTemplates,
  registerTaskTemplate,
  updateTaskTemplate,
  clearTaskInstances,
  buildCronExpression,
  type TaskTemplateType,
} from "./templates.js";

// Helper to clear all templates between tests
function clearAllTemplates(): void {
  const all = listTaskTemplates();
  for (const t of all) {
    deleteTaskTemplate(t.id);
  }
}

describe("task templates", () => {
  beforeEach(() => {
    clearTaskInstances();
    clearAllTemplates();
  });

  it("creates daily-report template", () => {
    const template = createTaskTemplate("daily-report", {
      name: "My Daily Report",
      params: { keywords: ["AI", "tech"] },
    });

    expect(template.name).toBe("My Daily Report");
    expect(template.type).toBe("daily-report");
    expect(template.enabled).toBe(true);
    expect(template.params.sources).toContain("news");
    expect(template.params.keywords).toEqual(["AI", "tech"]);
  });

  it("creates competitor-track template", () => {
    const template = createTaskTemplate("competitor-track", {
      params: { competitors: ["OpenAI", "Anthropic"] },
    });

    expect(template.type).toBe("competitor-track");
    expect(template.params.competitors).toEqual(["OpenAI", "Anthropic"]);
    expect(template.params.trackFields).toContain("releases");
  });

  it("creates alert-summary template", () => {
    const template = createTaskTemplate("alert-summary");

    expect(template.type).toBe("alert-summary");
    expect(template.params.severity).toContain("error");
    expect(template.params.timeWindow).toBe("1h");
  });

  it("registers and retrieves template", () => {
    const template = createTaskTemplate("custom", { name: "Test" });
    registerTaskTemplate("tpl-1", template);

    const retrieved = getTaskTemplate("tpl-1");
    expect(retrieved).toBeDefined();
    expect(retrieved?.name).toBe("Test");
  });

  it("lists all templates sorted by createdAt desc", async () => {
    registerTaskTemplate("tpl-a", createTaskTemplate("daily-report", { name: "A" }));
    await new Promise(r => setTimeout(r, 10)); // Small delay to ensure different timestamps
    registerTaskTemplate("tpl-b", createTaskTemplate("daily-report", { name: "B" }));

    const list = listTaskTemplates();
    expect(list).toHaveLength(2);
    expect(list[0].name).toBe("B");
    expect(list[1].name).toBe("A");
  });

  it("updates template", () => {
    const template = createTaskTemplate("daily-report", { name: "Old" });
    registerTaskTemplate("tpl-1", template);

    const updated = updateTaskTemplate("tpl-1", { name: "New", enabled: false });
    expect(updated?.name).toBe("New");
    expect(updated?.enabled).toBe(false);
  });

  it("deletes template", () => {
    registerTaskTemplate("tpl-del", createTaskTemplate("daily-report"));
    expect(getTaskTemplate("tpl-del")).toBeDefined();

    const deleted = deleteTaskTemplate("tpl-del");
    expect(deleted).toBe(true);
    expect(getTaskTemplate("tpl-del")).toBeUndefined();
  });

  it("executes template successfully", async () => {
    const template = createTaskTemplate("daily-report", { sessionKey: "test-session" });
    registerTaskTemplate("tpl-exec", template);

    let receivedSessionKey = "";
    let receivedMessage = "";

    const instance = await executeTaskTemplate("tpl-exec", async (sessionKey, message) => {
      receivedSessionKey = sessionKey;
      receivedMessage = message;
    });

    // Retrieve updated template from storage
    const updatedTemplate = getTaskTemplate("tpl-exec")!;

    expect(instance.status).toBe("completed");
    expect(receivedSessionKey).toBe("test-session");
    expect(receivedMessage).toContain("日报摘要");
    expect(updatedTemplate.lastRunAt).toBeDefined();
    expect(updatedTemplate.lastResult?.success).toBe(true);
  });

  it("lists task instances", async () => {
    const template = createTaskTemplate("daily-report");
    registerTaskTemplate("tpl-inst", template);

    await executeTaskTemplate("tpl-inst", async () => {});
    await executeTaskTemplate("tpl-inst", async () => {});

    const instances = listTaskInstances("tpl-inst");
    expect(instances).toHaveLength(2);
  });

  it("builds cron expression from defaults", () => {
    const daily = createTaskTemplate("daily-report");
    expect(buildCronExpression(daily)).toBe("0 9 * * *");

    const competitor = createTaskTemplate("competitor-track");
    expect(buildCronExpression(competitor)).toBe("0 10 * * 1");

    const alert = createTaskTemplate("alert-summary");
    expect(buildCronExpression(alert)).toBe("0 * * * *");
  });

  it("uses custom schedule over defaults", () => {
    const template = createTaskTemplate("daily-report", { schedule: "0 12 * * *" });
    expect(buildCronExpression(template)).toBe("0 12 * * *");
  });
});

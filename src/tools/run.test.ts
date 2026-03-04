import { describe, expect, it, beforeEach } from "vitest";
import { createRunTool, listRunAudit, clearRunAudit, type RunAuditRecord } from "./run.js";

describe("run tool audit", () => {
  beforeEach(() => {
    clearRunAudit();
  });

  it("records successful command execution", async () => {
    const runTool = createRunTool(["echo"]);
    await runTool.handler({ sessionKey: "test" }, { command: "echo hello" });

    const audit = listRunAudit();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      command: "echo hello",
      allowed: true,
    });
    expect(audit[0].durationMs).toBeGreaterThanOrEqual(0);
  });

  it("records blocked command", async () => {
    const runTool = createRunTool(["echo"]);
    await runTool.handler({ sessionKey: "test" }, { command: "rm -rf /" });

    const audit = listRunAudit();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      command: "rm -rf /",
      allowed: false,
      error: "Command not in whitelist: rm",
    });
  });

  it("records failed command execution", async () => {
    const runTool = createRunTool(["node"]);
    await runTool.handler({ sessionKey: "test" }, { command: "node --invalid-flag" });

    const audit = listRunAudit();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      command: "node --invalid-flag",
      allowed: true,
    });
    expect(audit[0].error).toBeDefined();
  });

  it("respects limit parameter", async () => {
    const runTool = createRunTool(["echo"]);
    for (let i = 0; i < 5; i++) {
      await runTool.handler({ sessionKey: "test" }, { command: `echo ${i}` });
    }

    const audit = listRunAudit(3);
    expect(audit).toHaveLength(3);
    // Most recent first
    expect(audit[0].command).toBe("echo 4");
    expect(audit[2].command).toBe("echo 2");
  });

  it("clears audit log", async () => {
    const runTool = createRunTool(["echo"]);
    await runTool.handler({ sessionKey: "test" }, { command: "echo test" });

    expect(listRunAudit()).toHaveLength(1);
    clearRunAudit();
    expect(listRunAudit()).toHaveLength(0);
  });
});

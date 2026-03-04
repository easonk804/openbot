/**
 * Run tool: execute local command/script with whitelist and timeout. Execution doc §4.5.
 * Enhanced with audit logging.
 */

import { exec } from "node:child_process";
import { promisify } from "node:util";

const execAsync = promisify(exec);

const DEFAULT_WHITELIST = ["echo", "date", "pwd", "ls", "dir", "whoami", "node", "npm", "npx"];
const DEFAULT_TIMEOUT_MS = 10_000;

export type RunAuditRecord = {
  timestamp: number;
  command: string;
  allowed: boolean;
  error?: string;
  exitCode?: number;
  durationMs: number;
};

const auditLog: RunAuditRecord[] = [];
const MAX_AUDIT_LOG_SIZE = 1000;

export function recordRunAudit(record: Omit<RunAuditRecord, "timestamp">): void {
  auditLog.push({ ...record, timestamp: Date.now() });
  if (auditLog.length > MAX_AUDIT_LOG_SIZE) {
    auditLog.splice(0, auditLog.length - MAX_AUDIT_LOG_SIZE);
  }
}

export function listRunAudit(limit = 100): RunAuditRecord[] {
  return auditLog.slice(-limit).reverse();
}

export function clearRunAudit(): void {
  auditLog.length = 0;
}

export function createRunTool(whitelist: string[] = DEFAULT_WHITELIST): import("./index.js").ToolDef {
  return {
    name: "run",
    schema: {
      name: "run",
      description: "Execute a shell command. Whitelist: " + whitelist.join(", "),
      parameters: {
        type: "object",
        properties: {
          command: { type: "string" },
          timeoutMs: { type: "number" },
        },
        required: ["command"],
      },
    },
    async handler(_ctx, params) {
      const cmd = String(params.command ?? "").trim();
      if (!cmd) {
        recordRunAudit({ command: "", allowed: false, error: "command required", durationMs: 0 });
        return { error: "command required" };
      }
      const parts = cmd.split(/\s+/);
      const base = parts[0]?.toLowerCase() ?? "";
      if (!whitelist.some((w) => base === w.toLowerCase() || base.endsWith("/" + w))) {
        recordRunAudit({ command: cmd, allowed: false, error: `Command not in whitelist: ${base}`, durationMs: 0 });
        return { error: `Command not in whitelist: ${base}` };
      }
      const timeoutMs = Math.min(Number(params.timeoutMs) || DEFAULT_TIMEOUT_MS, 30_000);
      const startTime = Date.now();
      try {
        const { stdout, stderr } = await execAsync(cmd, {
          timeout: timeoutMs,
          maxBuffer: 64 * 1024,
        });
        const durationMs = Date.now() - startTime;
        recordRunAudit({ command: cmd, allowed: true, durationMs });
        return { stdout: stdout.trim(), stderr: stderr?.trim() ?? "" };
      } catch (err) {
        const durationMs = Date.now() - startTime;
        const e = err as { stdout?: string; stderr?: string; message?: string; code?: number };
        recordRunAudit({
          command: cmd,
          allowed: true,
          error: e.message ?? String(err),
          exitCode: e.code ?? -1,
          durationMs,
        });
        return {
          error: e.message ?? String(err),
          stdout: e.stdout?.trim() ?? "",
          stderr: e.stderr?.trim() ?? "",
        };
      }
    },
  };
}

export const runTool = createRunTool();

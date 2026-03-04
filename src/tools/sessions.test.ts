import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { appendMessages } from "../session/store.js";
import {
  sessionsHistoryTool,
  sessionsListTool,
  sessionsSendTool,
} from "./sessions.js";

const tempDirs: string[] = [];

async function makeSessionsDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "openbot-sessions-tool-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
  tempDirs.length = 0;
});

describe("sessions tools", () => {
  it("lists and reads session history", async () => {
    const sessionsDir = await makeSessionsDir();
    await appendMessages("agent:main:alpha", [{ role: "user", content: "hello" }], 50, { sessionsDir });
    await appendMessages("agent:main:beta", [{ role: "assistant", content: "world" }], 50, { sessionsDir });

    const list = (await sessionsListTool.handler(
      { sessionKey: "agent:main:test" },
      { sessionsDir, limit: 10 },
    )) as { sessions: string[] };
    expect(list.sessions).toContain("agent_main_alpha");
    expect(list.sessions).toContain("agent_main_beta");

    const history = (await sessionsHistoryTool.handler(
      { sessionKey: "agent:main:test" },
      { sessionKey: "agent:main:alpha", sessionsDir, limit: 10 },
    )) as { messages: Array<{ content: string }> };
    expect(history.messages[0]?.content).toBe("hello");
  });

  it("sends to another session via scheduler", async () => {
    const calls: Array<{ sessionKey: string; message: string }> = [];
    const result = (await sessionsSendTool.handler(
      {
        sessionKey: "agent:main:source",
        scheduleAgentRun: async (sessionKey: string, message: string) => {
          calls.push({ sessionKey, message });
        },
      },
      { sessionKey: "agent:main:target", message: "ping" },
    )) as { ok: boolean; queued: boolean };

    expect(result.ok).toBe(true);
    expect(result.queued).toBe(true);
    expect(calls).toEqual([{ sessionKey: "agent:main:target", message: "ping" }]);
  });
});

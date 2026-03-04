import { describe, it, expect, beforeEach, afterAll } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { appendMessages, getRecentMessages, listSessionKeys } from "./store.js";

const TEST_DIR = path.join(process.cwd(), "sessions_test_m5");
const opts = { sessionsDir: TEST_DIR };

describe("session store", () => {
  beforeEach(async () => {
    await fs.rm(TEST_DIR, { recursive: true }).catch(() => {});
  });
  afterAll(async () => {
    await fs.rm(TEST_DIR, { recursive: true }).catch(() => {});
  });

  it("append and get messages", async () => {
    await appendMessages("agent:main:test", [{ role: "user", content: "Hi" }], 50, opts);
    const msgs = await getRecentMessages("agent:main:test", 50, opts);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]?.role).toBe("user");
    expect(msgs[0]?.content).toBe("Hi");
  });

  it("prunes when over maxMessages", async () => {
    for (let i = 0; i < 60; i++) {
      await appendMessages("agent:main:overflow", [{ role: "user", content: `m${i}` }], 10, opts);
    }
    const msgs = await getRecentMessages("agent:main:overflow", 20, opts);
    expect(msgs.length).toBeLessThanOrEqual(10);
  });

  it("lists session key files", async () => {
    await appendMessages("agent:main:a", [{ role: "user", content: "one" }], 50, opts);
    await appendMessages("agent:main:b", [{ role: "user", content: "two" }], 50, opts);
    const sessions = await listSessionKeys(opts);
    expect(sessions.length).toBe(2);
    expect(sessions).toContain("agent_main_a");
    expect(sessions).toContain("agent_main_b");
  });
});

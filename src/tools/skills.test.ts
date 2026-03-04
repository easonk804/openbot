import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { skillsTool } from "./skills.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "openbot-skills-tool-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
  tempDirs.length = 0;
});

describe("skills tool", () => {
  it("lists, enables and runs a local skill", async () => {
    const dir = await makeTempDir();
    const skillsDir = path.join(dir, "skills");
    const statePath = path.join(dir, "state", "skills-enabled.json");
    await fs.mkdir(skillsDir, { recursive: true });
    await fs.writeFile(path.join(skillsDir, "hello.md"), "You are a concise helper.", "utf-8");

    const list = (await skillsTool.handler(
      { sessionKey: "agent:main:test" },
      { action: "list", skillsDir, statePath },
    )) as { available: string[]; enabled: string[] };
    expect(list.available).toContain("hello");
    expect(list.enabled).toEqual([]);

    const enabled = (await skillsTool.handler(
      { sessionKey: "agent:main:test" },
      { action: "enable", name: "hello", skillsDir, statePath },
    )) as { ok: boolean; enabled: string[] };
    expect(enabled.ok).toBe(true);
    expect(enabled.enabled).toContain("hello");

    const run = (await skillsTool.handler(
      { sessionKey: "agent:main:test" },
      { action: "run", name: "hello", input: "Draft a title", skillsDir, statePath },
    )) as { ok: boolean; output: string };
    expect(run.ok).toBe(true);
    expect(run.output).toContain("You are a concise helper.");
    expect(run.output).toContain("Draft a title");
  });
});

import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  approvePairCode,
  ensurePairCode,
  isPeerAllowed,
  listPendingPairCodes,
} from "./pairing.js";

const tempDirs: string[] = [];

async function makeStorePath(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "openbot-pairing-"));
  tempDirs.push(dir);
  return path.join(dir, "pairing.json");
}

afterEach(async () => {
  await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
  tempDirs.length = 0;
});

describe("pairing store", () => {
  it("creates stable code for same peer before ttl", async () => {
    const storePath = await makeStorePath();
    const code1 = await ensurePairCode({
      storePath,
      channelId: "telegram",
      peer: "u1",
      ttlSec: 300,
    });
    const code2 = await ensurePairCode({
      storePath,
      channelId: "telegram",
      peer: "u1",
      ttlSec: 300,
    });
    expect(code1).toBeTruthy();
    expect(code2).toBe(code1);
  });

  it("approve flow adds peer into allowlist", async () => {
    const storePath = await makeStorePath();
    const code = await ensurePairCode({
      storePath,
      channelId: "discord",
      peer: "user-123",
      ttlSec: 300,
    });

    const before = await isPeerAllowed({
      storePath,
      channelId: "discord",
      peer: "user-123",
    });
    expect(before).toBe(false);

    const approved = await approvePairCode({
      storePath,
      channelId: "discord",
      code,
    });
    expect(approved.ok).toBe(true);

    const after = await isPeerAllowed({
      storePath,
      channelId: "discord",
      peer: "user-123",
    });
    expect(after).toBe(true);
  });

  it("lists pending codes with optional channel filter", async () => {
    const storePath = await makeStorePath();
    await ensurePairCode({
      storePath,
      channelId: "telegram",
      peer: "u1",
      ttlSec: 300,
    });
    await ensurePairCode({
      storePath,
      channelId: "discord",
      peer: "u2",
      ttlSec: 300,
    });

    const all = await listPendingPairCodes({ storePath });
    expect(all).toHaveLength(2);

    const telegramOnly = await listPendingPairCodes({ storePath, channelId: "telegram" });
    expect(telegramOnly).toHaveLength(1);
    expect(telegramOnly[0]?.channelId).toBe("telegram");
  });
});

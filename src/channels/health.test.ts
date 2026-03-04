import { describe, expect, it, beforeEach } from "vitest";
import {
  getChannelHealth,
  listChannelHealth,
  recordChannelError,
  recordChannelSuccess,
  resetChannelHealth,
  updateChannelConfigStatus,
} from "./health.js";

describe("channel health", () => {
  beforeEach(() => {
    resetChannelHealth();
  });

  it("records success and calculates success rate", () => {
    recordChannelSuccess("telegram");
    recordChannelSuccess("telegram");
    recordChannelError("telegram", "network timeout");

    const h = getChannelHealth("telegram")!;
    expect(h.total).toBe(3);
    expect(h.success).toBe(2);
    expect(h.error).toBe(1);
    expect(h.successRate).toBe(67);
    expect(h.lastError).toBe("network timeout");
    expect(h.lastSuccessAt).toBeGreaterThan(0);
    expect(h.lastErrorAt).toBeGreaterThan(0);
  });

  it("tracks config status", () => {
    updateChannelConfigStatus("whatsapp", false, ["accessToken", "phoneNumberId"]);
    const h = getChannelHealth("whatsapp")!;
    expect(h.configOk).toBe(false);
    expect(h.configMissing).toEqual(["accessToken", "phoneNumberId"]);
  });

  it("lists all channel health sorted", () => {
    recordChannelSuccess("slack");
    recordChannelSuccess("discord");
    recordChannelSuccess("telegram");

    const list = listChannelHealth();
    expect(list.map((h) => h.channelId)).toEqual(["discord", "slack", "telegram"]);
  });

  it("returns undefined for unknown channel", () => {
    expect(getChannelHealth("unknown")).toBeUndefined();
  });

  it("truncates long error messages", () => {
    const longError = "x".repeat(300);
    recordChannelError("telegram", longError);
    expect(getChannelHealth("telegram")!.lastError!.length).toBeLessThanOrEqual(200);
  });
});

import { describe, it, expect } from "vitest";
import { resolveRoute } from "./router.js";

describe("router", () => {
  const cfg = {
    agents: {
      list: [{ id: "main" }, { id: "coding" }],
      defaultId: "main",
      bindings: [
        { agentId: "coding", match: { channel: "slack", teamId: "T123" } },
        { agentId: "coding", match: { channel: "discord", guildId: "G456" } },
      ],
    },
    session: { dmScope: "per-channel-peer" as const },
  };

  it("default agent for webchat dm", () => {
    const r = resolveRoute(cfg as any, { channelId: "webchat", peer: { kind: "dm", id: "user1" } });
    expect(r.agentId).toBe("main");
    expect(r.sessionKey).toContain("peer:user1");
  });

  it("per-channel-peer session key", () => {
    const r = resolveRoute(cfg as any, { channelId: "telegram", peer: { kind: "dm", id: "123" } });
    expect(r.sessionKey).toBe("agent:main:telegram:peer:123");
  });

  it("binding by teamId routes to coding", () => {
    const r = resolveRoute(cfg as any, { channelId: "slack", teamId: "T123", peer: { kind: "dm", id: "U1" } });
    expect(r.agentId).toBe("coding");
  });

  it("binding by guildId routes to coding", () => {
    const r = resolveRoute(cfg as any, { channelId: "discord", guildId: "G456" });
    expect(r.agentId).toBe("coding");
  });
});

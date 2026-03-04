import { describe, it, expect } from "vitest";
import { loadConfig, getConfigPath } from "./load.js";

describe("config load", () => {
  it("getConfigPath returns default when no arg", () => {
    const p = getConfigPath();
    expect(p).toContain("config");
    expect(p).toContain("openclaw.json");
  });

  it("loadConfig returns merged defaults", async () => {
    const cfg = await loadConfig("/nonexistent/path.json");
    expect(cfg.gateway?.port).toBe(8765);
    expect(cfg.agents?.list).toBeDefined();
    expect(cfg.session?.dmScope).toBe("per-channel-peer");
    expect(cfg.session?.groupPolicy).toBe("open");
    expect(cfg.tools?.search?.strategy).toBe("fallback");
    expect(cfg.tools?.search?.providerOrder).toEqual(["brave", "tavily", "serpapi"]);
    expect(cfg.tools?.search?.provider).toBe("brave");
    expect(cfg.tools?.search?.defaultLimit).toBe(5);
    expect(cfg.tools?.search?.providers?.brave?.enabled).toBe(true);
    expect(cfg.tools?.search?.providers?.tavily?.enabled).toBe(true);
    expect(cfg.tools?.search?.providers?.serpapi?.enabled).toBe(true);
    expect(cfg.tools?.http?.enabled).toBe(true);
    expect(cfg.tools?.http?.allowDomains).toEqual([]);
    expect(cfg.tools?.http?.allowHeaders).toContain("authorization");
    expect(cfg.tools?.http?.timeoutMs).toBe(12_000);
  });
});

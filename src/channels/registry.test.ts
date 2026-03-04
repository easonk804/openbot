import { beforeEach, describe, expect, it } from "vitest";
import type { ChannelAdapter } from "./base.js";
import {
  hasChannelAdapterLoader,
  listChannelAdapterLoaders,
  loadChannelAdapterFromRegistry,
  registerBuiltinChannelAdapterLoaders,
  registerChannelAdapterLoader,
  resetChannelAdapterLoaders,
} from "./registry.js";

describe("channel adapter registry", () => {
  beforeEach(() => {
    resetChannelAdapterLoaders();
  });

  it("registers built-in loaders", () => {
    registerBuiltinChannelAdapterLoaders();
    expect(hasChannelAdapterLoader("telegram")).toBe(true);
    expect(hasChannelAdapterLoader("whatsapp")).toBe(true);
    expect(hasChannelAdapterLoader("googlechat")).toBe(true);
    expect(hasChannelAdapterLoader("teams")).toBe(true);
    expect(hasChannelAdapterLoader("matrix")).toBe(true);
    expect(hasChannelAdapterLoader("signal")).toBe(true);
    expect(hasChannelAdapterLoader("line")).toBe(true);
    expect(hasChannelAdapterLoader("feishu")).toBe(true);
    expect(listChannelAdapterLoaders()).toContain("discord");
  });

  it("loads custom channel adapter from registry", async () => {
    const fakeAdapter: ChannelAdapter = {
      async start() {
        return;
      },
      async stop() {
        return;
      },
      async send() {
        return;
      },
    };
    registerChannelAdapterLoader("dummy", async () => fakeAdapter);
    const loaded = await loadChannelAdapterFromRegistry("dummy", {});
    expect(loaded).toBe(fakeAdapter);
  });

  it("returns null for unknown channel", async () => {
    const loaded = await loadChannelAdapterFromRegistry("missing", {});
    expect(loaded).toBeNull();
  });
});

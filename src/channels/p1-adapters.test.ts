import { describe, expect, it } from "vitest";
import type { InboundMessage } from "./base.js";
import { createGoogleChatAdapter } from "./googlechat.js";
import { createTeamsAdapter } from "./teams.js";
import { createMatrixAdapter } from "./matrix.js";
import { createSignalAdapter } from "./signal.js";
import { createLineAdapter } from "./line.js";
import { createFeishuAdapter } from "./feishu.js";

describe("P1 additional channel adapters", () => {
  it("googlechat adapter starts and receives pushed inbound", async () => {
    const adapter = await createGoogleChatAdapter("googlechat", { verifyToken: "x" });
    expect(adapter).toBeTruthy();
    const received: InboundMessage[] = [];
    await adapter!.start({
      config: {},
      onInbound: async (msg) => {
        received.push(msg);
      },
    });
    adapter!.pushInbound({
      channelId: "googlechat",
      peer: "spaces/aaa",
      peerKind: "group",
      body: "hello",
    });
    expect(received).toHaveLength(1);
    await adapter!.stop();
  });

  it("teams adapter starts and receives pushed inbound", async () => {
    const adapter = await createTeamsAdapter("teams", { verifyToken: "x" });
    expect(adapter).toBeTruthy();
    const received: InboundMessage[] = [];
    await adapter!.start({
      config: {},
      onInbound: async (msg) => {
        received.push(msg);
      },
    });
    adapter!.pushInbound({
      channelId: "teams",
      peer: "conv-1",
      peerKind: "dm",
      body: "hello",
    });
    expect(received).toHaveLength(1);
    await adapter!.stop();
  });

  it("matrix adapter starts and receives pushed inbound", async () => {
    const adapter = await createMatrixAdapter("matrix", { verifyToken: "x" });
    expect(adapter).toBeTruthy();
    const received: InboundMessage[] = [];
    await adapter!.start({
      config: {},
      onInbound: async (msg) => {
        received.push(msg);
      },
    });
    adapter!.pushInbound({
      channelId: "matrix",
      peer: "!room:example.org",
      peerKind: "group",
      body: "hello",
    });
    expect(received).toHaveLength(1);
    await adapter!.stop();
  });

  it("signal adapter starts and receives pushed inbound", async () => {
    const adapter = await createSignalAdapter("signal", { verifyToken: "x" });
    expect(adapter).toBeTruthy();
    const received: InboundMessage[] = [];
    await adapter!.start({
      config: {},
      onInbound: async (msg) => {
        received.push(msg);
      },
    });
    adapter!.pushInbound({
      channelId: "signal",
      peer: "+123",
      peerKind: "dm",
      body: "hello",
    });
    expect(received).toHaveLength(1);
    await adapter!.stop();
  });

  it("line adapter starts and receives pushed inbound", async () => {
    const adapter = await createLineAdapter("line", { verifyToken: "x" });
    expect(adapter).toBeTruthy();
    const received: InboundMessage[] = [];
    await adapter!.start({
      config: {},
      onInbound: async (msg) => {
        received.push(msg);
      },
    });
    adapter!.pushInbound({
      channelId: "line",
      peer: "U123",
      peerKind: "dm",
      body: "hello",
    });
    expect(received).toHaveLength(1);
    await adapter!.stop();
  });

  it("feishu adapter starts and receives pushed inbound", async () => {
    const adapter = await createFeishuAdapter("feishu", { verifyToken: "x" });
    expect(adapter).toBeTruthy();
    const received: InboundMessage[] = [];
    await adapter!.start({
      config: {},
      onInbound: async (msg) => {
        received.push(msg);
      },
    });
    adapter!.pushInbound({
      channelId: "feishu",
      peer: "oc_123",
      peerKind: "group",
      body: "hello",
    });
    expect(received).toHaveLength(1);
    await adapter!.stop();
  });
});

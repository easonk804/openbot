/**
 * Channel manager: starts adapters from config, routes inbound to agent.
 */

import type { OpenBotConfig } from "../config/types.js";
import type { ChannelAdapter, InboundMessage, OutboundMessage } from "./base.js";
import { resolveRoute } from "../session/router.js";
import { appendMessages, getRecentMessages } from "../session/store.js";
import type { AgentClient } from "../agent/client.js";
import path from "node:path";
import { runInSessionQueue } from "../session/run-queue.js";
import {
  ensurePairCode,
  isPeerAllowed,
  type PairingPolicy,
} from "../security/pairing.js";
import { assessChannelConfig } from "./config-check.js";
import {
  recordChannelError,
  recordChannelSuccess,
  updateChannelConfigStatus,
} from "./health.js";

export type ChannelManagerContext = {
  cfg: OpenBotConfig;
  agentClient: AgentClient;
};

export type ChannelManager = {
  start(ctx: ChannelManagerContext): Promise<void>;
  stop(): Promise<void>;
  send(message: OutboundMessage): Promise<void>;
};

const adapters = new Map<string, ChannelAdapter>();

export function registerChannel(channelId: string, adapter: ChannelAdapter): void {
  adapters.set(channelId, adapter);
}

export function getAdapter(channelId: string): ChannelAdapter | undefined {
  return adapters.get(channelId);
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

function readAllowFrom(channelCfg: Record<string, unknown>): string[] {
  const allowFrom = channelCfg.allowFrom;
  if (!Array.isArray(allowFrom)) return [];
  return allowFrom
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);
}

function readDmPolicy(
  cfg: OpenBotConfig,
  channelCfg: Record<string, unknown>,
): PairingPolicy {
  const p = channelCfg.dmPolicy ?? cfg.session?.dmPolicy ?? "pairing";
  if (p === "open" || p === "allowlist" || p === "pairing" || p === "closed" || p === "disabled") {
    return p;
  }
  return "pairing";
}

function readGroupPolicy(
  cfg: OpenBotConfig,
  channelCfg: Record<string, unknown>,
): "open" | "allowlist" | "disabled" {
  const p = channelCfg.groupPolicy ?? cfg.session?.groupPolicy ?? "open";
  if (p === "open" || p === "allowlist" || p === "disabled") {
    return p;
  }
  return "open";
}

function readGroupAllowFrom(channelCfg: Record<string, unknown>): string[] {
  const allowFrom = channelCfg.groupAllowFrom;
  if (Array.isArray(allowFrom)) {
    return allowFrom
      .map((v) => (typeof v === "string" ? v.trim() : ""))
      .filter(Boolean);
  }
  return readAllowFrom(channelCfg);
}

async function enforceDmAccess(
  cfg: OpenBotConfig,
  msg: InboundMessage,
): Promise<boolean> {
  const channelCfg = asRecord(cfg.channels?.[msg.channelId]);
  const storePath =
    cfg.session?.pairingStorePath ?? path.join(process.cwd(), "state", "pairing.json");
  const ttlSec = cfg.session?.pairingCodeTtlSec ?? 900;
  const adapter = getAdapter(msg.channelId);

  if (msg.peerKind !== "dm") {
    const groupPolicy = readGroupPolicy(cfg, channelCfg);
    const allowFrom = readGroupAllowFrom(channelCfg);
    if (groupPolicy === "open") return true;

    const allowed = await isPeerAllowed({
      storePath,
      channelId: msg.channelId,
      peer: msg.peer,
      staticAllowList: allowFrom,
    });
    if (allowed) return true;

    if (groupPolicy === "disabled") {
      await adapter?.send({
        channelId: msg.channelId,
        accountId: msg.accountId,
        to: msg.peer,
        body: "Group access is disabled for this channel.",
      });
      return false;
    }

    await adapter?.send({
      channelId: msg.channelId,
      accountId: msg.accountId,
      to: msg.peer,
      body: "This group is not in allowlist yet.",
    });
    return false;
  }

  const policy = readDmPolicy(cfg, channelCfg);
  const allowFrom = readAllowFrom(channelCfg);
  const sender = msg.peer;

  if (policy === "open") {
    if (allowFrom.length === 0 || allowFrom.includes("*")) return true;
    return await isPeerAllowed({
      storePath,
      channelId: msg.channelId,
      peer: sender,
      staticAllowList: allowFrom,
    });
  }

  const allowed = await isPeerAllowed({
    storePath,
    channelId: msg.channelId,
    peer: sender,
    staticAllowList: allowFrom,
  });
  if (allowed) return true;

  if (policy === "closed" || policy === "disabled") {
    await adapter?.send({
      channelId: msg.channelId,
      accountId: msg.accountId,
      to: msg.peer,
      body: "DM access is closed for this channel.",
    });
    return false;
  }

  if (policy === "allowlist") {
    await adapter?.send({
      channelId: msg.channelId,
      accountId: msg.accountId,
      to: msg.peer,
      body: "You are not in DM allowlist yet.",
    });
    return false;
  }

  const code = await ensurePairCode({
    storePath,
    channelId: msg.channelId,
    peer: sender,
    ttlSec,
  });
  await adapter?.send({
    channelId: msg.channelId,
    accountId: msg.accountId,
    to: msg.peer,
    body: `Pairing required. Code: ${code}. Approve with: openbot pairing approve ${msg.channelId} ${code}`,
  });
  return false;
}

export async function createChannelManager(
  cfg: OpenBotConfig,
  loadAdapter: (channelId: string, channelCfg: unknown) => Promise<ChannelAdapter | null>,
): Promise<ChannelManager> {
  const started = new Map<string, ChannelAdapter>();

  return {
    async start(ctx) {
      const channels = cfg.channels ?? {};
      for (const [channelId, channelCfg] of Object.entries(channels)) {
        if (!channelCfg || typeof channelCfg !== "object") continue;
        const adapter = await loadAdapter(channelId, channelCfg);
        if (!adapter) continue;
        const check = assessChannelConfig(channelId, channelCfg as Record<string, unknown>);
        updateChannelConfigStatus(channelId, check.configured, check.missing);
        registerChannel(channelId, adapter);
        await adapter.start({
          config: channelCfg as Record<string, unknown>,
          onInbound: (msg) => handleInbound(ctx, msg),
        });
        started.set(channelId, adapter);
      }
    },
    async stop() {
      for (const adapter of started.values()) {
        await adapter.stop();
      }
      started.clear();
      adapters.clear();
    },
    async send(message) {
      const adapter = adapters.get(message.channelId);
      if (!adapter) return;
      try {
        await adapter.send(message);
        recordChannelSuccess(message.channelId);
      } catch (err) {
        recordChannelError(message.channelId, String((err as Error).message || err));
        throw err;
      }
    },
  };
}

async function handleInbound(
  ctx: ChannelManagerContext,
  msg: InboundMessage,
): Promise<void> {
  const { cfg, agentClient } = ctx;
  if (!(await enforceDmAccess(cfg, msg))) {
    return;
  }
  const route = resolveRoute(cfg, {
    channelId: msg.channelId,
    accountId: msg.accountId,
    peer:
      msg.peerKind === "dm"
        ? { kind: "dm", id: msg.peer }
        : { kind: msg.peerKind as "group" | "channel", id: msg.peer },
    guildId: msg.guildId,
    teamId: msg.teamId,
  });
  const maxMessages = cfg.session?.maxMessagesPerSession ?? 50;
  const sessionOpts = {
    maxMessages,
    maxTokensPerSession: cfg.session?.maxTokensPerSession,
  };
  let replyText = "";
  await runInSessionQueue(route.sessionKey, async () => {
    const currentKey = route.sessionKey.trim().toLowerCase();
    const scheduleAgentRun = async (sessionKey: string, msg: string) => {
      const runOnce = async () => {
        await appendMessages(
          sessionKey,
          [{ role: "user", content: msg, timestamp: Date.now() }],
          maxMessages,
          sessionOpts,
        );
        const msgs = await getRecentMessages(sessionKey, maxMessages, sessionOpts);
        await agentClient.run(
          { session: { id: sessionKey, messages: msgs } },
          () => {},
          async (done) => {
            if (done.text) {
              await appendMessages(
                sessionKey,
                [{ role: "assistant", content: done.text, timestamp: Date.now() }],
                maxMessages,
                sessionOpts,
              );
            }
          },
          { sessionKey, scheduleAgentRun },
        );
      };

      const targetKey = sessionKey.trim().toLowerCase();
      if (targetKey === currentKey) {
        await runOnce();
        return;
      }
      await runInSessionQueue(sessionKey, runOnce);
    };

    await appendMessages(
      route.sessionKey,
      [{ role: "user", content: msg.body, timestamp: msg.timestamp ?? Date.now() }],
      maxMessages,
      sessionOpts,
    );
    const messages = await getRecentMessages(route.sessionKey, maxMessages, sessionOpts);
    await agentClient.run(
      { session: { id: route.sessionKey, messages } },
      (chunk) => {
        if (chunk.text) replyText += chunk.text;
      },
      async (done) => {
        if (done.text) {
          replyText = done.text;
          await appendMessages(
            route.sessionKey,
            [{ role: "assistant", content: done.text, timestamp: Date.now() }],
            maxMessages,
            sessionOpts,
          );
        }
      },
      { sessionKey: route.sessionKey, scheduleAgentRun },
    );
  });
  if (replyText) {
    await getAdapter(msg.channelId)?.send({
      channelId: msg.channelId,
      accountId: msg.accountId,
      to: msg.peer,
      body: replyText,
    });
  }
}

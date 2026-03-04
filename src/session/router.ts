/**
 * Session key generation and routing (execution doc §4.3, §4.4).
 * Session key shapes: main, per-channel-peer, group/channel/thread.
 */

import type { OpenBotConfig } from "../config/types.js";

export type RoutePeerKind = "dm" | "group" | "channel";

export type RoutePeer = { kind: RoutePeerKind; id: string };

export type RouteInput = {
  channelId: string;
  accountId?: string | null;
  peer?: RoutePeer | null;
  /** Thread id for group/channel (session key: ...:thread:<threadId>) */
  threadId?: string | null;
  guildId?: string | null;
  teamId?: string | null;
};

export type RouteResult = {
  agentId: string;
  sessionKey: string;
  matchedBy: "peer" | "guild" | "team" | "account" | "channel" | "default";
};

const DEFAULT_AGENT = "main";
const DEFAULT_ACCOUNT = "default";

function norm(s: string | undefined | null): string {
  return (s ?? "").trim().toLowerCase();
}

function buildMainKey(agentId: string, mainKey = "main"): string {
  return `agent:${norm(agentId)}:${mainKey || "main"}`;
}

function buildPeerKey(
  agentId: string,
  channelId: string,
  accountId: string,
  peerKind: string,
  peerId: string,
  dmScope: string,
  threadId?: string | null,
): string {
  const ch = norm(channelId) || "unknown";
  const acc = norm(accountId) || DEFAULT_ACCOUNT;
  const pid = norm(peerId) || "unknown";
  const tid = (threadId ?? "").trim().toLowerCase();
  if (peerKind === "dm") {
    if (dmScope === "per-channel-peer" && pid) {
      return `agent:${norm(agentId)}:${ch}:peer:${pid}`;
    }
    if (dmScope === "per-account-channel-peer" && pid) {
      return `agent:${norm(agentId)}:${ch}:${acc}:peer:${pid}`;
    }
    if (dmScope === "per-peer" && pid) {
      return `agent:${norm(agentId)}:peer:${pid}`;
    }
    return buildMainKey(agentId);
  }
  if (peerKind === "group" || peerKind === "channel") {
    const base = `agent:${norm(agentId)}:${ch}:${peerKind}:${pid}`;
    return tid ? `${base}:thread:${tid}` : base;
  }
  return buildMainKey(agentId);
}

function listBindings(cfg: OpenBotConfig): Array<{ agentId: string; match?: Record<string, unknown> }> {
  const bindings = cfg.agents?.bindings;
  return Array.isArray(bindings) ? bindings : [];
}

function defaultAgentId(cfg: OpenBotConfig): string {
  return norm(cfg.agents?.defaultId ?? DEFAULT_AGENT) || DEFAULT_AGENT;
}

function pickAgent(cfg: OpenBotConfig, agentId: string): string {
  const list = cfg.agents?.list ?? [];
  const id = norm(agentId);
  if (!id) return defaultAgentId(cfg);
  const found = list.find((a) => norm((a as { id?: string }).id) === id);
  return found ? norm((found as { id: string }).id) : defaultAgentId(cfg);
}

export function resolveRoute(cfg: OpenBotConfig, input: RouteInput): RouteResult {
  const channelId = norm(input.channelId);
  const accountId = norm(input.accountId) || DEFAULT_ACCOUNT;
  const peer = input.peer
    ? { kind: input.peer.kind, id: (input.peer.id ?? "").trim() }
    : null;
  const guildId = norm(input.guildId);
  const teamId = norm(input.teamId);
  const dmScope = cfg.session?.dmScope ?? "per-channel-peer";
  const bindings = listBindings(cfg).filter((b) => {
    const m = b.match as { channel?: string } | undefined;
    return m && norm(m.channel) === channelId;
  });

  const choose = (agentId: string, matchedBy: RouteResult["matchedBy"]): RouteResult => {
    const resolvedAgentId = pickAgent(cfg, agentId);
    const peerKind = peer?.kind ?? "dm";
    const peerId = peer?.id ?? "";
    const sessionKey = buildPeerKey(
      resolvedAgentId,
      channelId,
      accountId,
      peerKind,
      peerId,
      dmScope,
      input.threadId,
    );
    return { agentId: resolvedAgentId, sessionKey, matchedBy };
  };

  if (peer) {
    const m = peer as { kind: string; id: string };
    const match = bindings.find((b) => {
      const p = (b.match as { peer?: { kind?: string; id?: string } })?.peer;
      return p && norm(p.kind) === norm(m.kind) && norm(p.id) === norm(m.id);
    });
    if (match) return choose(match.agentId, "peer");
  }

  if (guildId) {
    const match = bindings.find((b) => {
      const g = (b.match as { guildId?: string })?.guildId;
      return g && norm(g) === guildId;
    });
    if (match) return choose(match.agentId, "guild");
  }

  if (teamId) {
    const match = bindings.find((b) => {
      const t = (b.match as { teamId?: string })?.teamId;
      return t && norm(t) === teamId;
    });
    if (match) return choose(match.agentId, "team");
  }

  const accountMatch = bindings.find((b) => {
    const m = b.match as { accountId?: string; peer?: unknown } | undefined;
    return m && m.accountId !== "*" && !m.peer && norm(m.accountId) === accountId;
  });
  if (accountMatch) return choose(accountMatch.agentId, "account");

  const channelMatch = bindings.find((b) => {
    const m = b.match as { accountId?: string; peer?: unknown } | undefined;
    return m && (m.accountId === "*" || !m.accountId) && !m.peer;
  });
  if (channelMatch) return choose(channelMatch.agentId, "channel");

  return choose(defaultAgentId(cfg), "default");
}

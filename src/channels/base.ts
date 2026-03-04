/**
 * Unified channel interface (execution doc §4.2).
 */

export type InboundMessage = {
  channelId: string;
  accountId?: string;
  peer: string;
  peerKind: "dm" | "group" | "channel";
  guildId?: string;
  teamId?: string;
  body: string;
  attachments?: Array<{ url?: string; type?: string }>;
  id?: string;
  timestamp?: number;
};

export type OutboundMessage = {
  channelId: string;
  accountId?: string;
  to: string;
  body: string;
  attachments?: unknown[];
};

export type ChannelContext = {
  config: Record<string, unknown>;
  onInbound: (msg: InboundMessage) => void | Promise<void>;
};

export type ChannelAdapter = {
  start(ctx: ChannelContext): Promise<void>;
  stop(): Promise<void>;
  send(message: OutboundMessage): Promise<void>;
};

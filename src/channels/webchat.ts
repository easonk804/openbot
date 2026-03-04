/**
 * WebChat adapter: in-process; messages are delivered via Gateway WS, not a separate process.
 * This adapter just defines the channel id and contract; actual delivery is in gateway WS.
 */

import type { ChannelAdapter, InboundMessage, OutboundMessage } from "./base.js";

export const WEBCHAT_CHANNEL_ID = "webchat";

export type WebChatChannelAdapter = ChannelAdapter & {
  channelId: string;
  pushInbound(msg: InboundMessage): void;
  takeOutbound(): OutboundMessage | null;
};

export function createWebChatAdapter(): WebChatChannelAdapter {
  let onInbound: ((msg: InboundMessage) => void) | null = null;
  const pendingOutbound: OutboundMessage[] = [];

  return {
    channelId: WEBCHAT_CHANNEL_ID,
    pushInbound(msg: InboundMessage) {
      if (onInbound) onInbound(msg);
    },
    takeOutbound(): OutboundMessage | null {
      return pendingOutbound.shift() ?? null;
    },
    async start(ctx) {
      onInbound = (m) => void ctx.onInbound(m);
    },
    async stop() {
      onInbound = null;
      pendingOutbound.length = 0;
    },
    async send(message: OutboundMessage) {
      pendingOutbound.push(message);
    },
  };
}

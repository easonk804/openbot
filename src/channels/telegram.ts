/**
 * Telegram channel adapter (Bot API). Needs config.channels.telegram.token.
 */

import type { ChannelAdapter, ChannelContext, InboundMessage, OutboundMessage } from "./base.js";
import { withRetry } from "./reconnect.js";

function getToken(config: Record<string, unknown>): string | null {
  const t = config.token ?? config.botToken;
  return typeof t === "string" && t.trim() ? t.trim() : null;
}

export async function createTelegramAdapter(
  channelId: string,
  config: Record<string, unknown>,
): Promise<ChannelAdapter | null> {
  const token = getToken(config);
  if (!token) return null;

  let bot: import("grammy").Bot | null = null;

  return {
    async start(ctx: ChannelContext) {
      const { Bot } = await import("grammy");
      bot = new Bot(token);
      bot.on("message:text", async (updateCtx) => {
        const msg = updateCtx.message;
        if (!msg?.chat) return;
        const chat = msg.chat;
        const t = (chat as { type: string }).type;
        const peerKind: "dm" | "group" | "channel" =
          t === "private" ? "dm" : t === "channel" ? "channel" : "group";
        const inbound: InboundMessage = {
          channelId,
          peer: String(chat.id),
          peerKind,
          body: msg.text ?? "",
          id: String(msg.message_id),
          timestamp: msg.date ? msg.date * 1000 : undefined,
        };
        await ctx.onInbound(inbound);
      });
      await withRetry(
        () => bot!.start({ drop_pending_updates: true }),
        { maxRetries: 5 },
        (err, n) => console.warn(`[telegram] reconnect attempt ${n}:`, err.message),
      );
    },
    async stop() {
      if (bot) {
        bot.stop();
        bot = null;
      }
    },
    async send(message: OutboundMessage) {
      if (!bot) return;
      const chatId = message.to;
      await bot.api.sendMessage(chatId, message.body);
    },
  };
}

/**
 * Discord channel adapter. Needs config.channels.discord.token.
 */

import type { ChannelAdapter, ChannelContext, InboundMessage, OutboundMessage } from "./base.js";

function getToken(config: Record<string, unknown>): string | null {
  const t = config.token;
  return typeof t === "string" && t.trim() ? t.trim() : null;
}

export async function createDiscordAdapter(
  channelId: string,
  config: Record<string, unknown>,
): Promise<ChannelAdapter | null> {
  const token = getToken(config);
  if (!token) return null;

  let client: import("discord.js").Client | null = null;

  return {
    async start(ctx: ChannelContext) {
      const { Client, GatewayIntentBits } = await import("discord.js");
      client = new Client({
        intents: [
          GatewayIntentBits.Guilds,
          GatewayIntentBits.GuildMessages,
          GatewayIntentBits.DirectMessages,
          GatewayIntentBits.MessageContent,
        ],
      });
      client.on("messageCreate", async (msg) => {
        if (msg.author.bot) return;
        const isDm = !msg.guild;
        const peerKind = isDm ? "dm" : (msg.channel?.isThread?.() ? "channel" : "group");
        const peerId = isDm
          ? msg.channel?.id ?? msg.author.id
          : `${msg.guild?.id ?? ""}:${msg.channel?.id ?? ""}`;
        const inbound: InboundMessage = {
          channelId,
          peer: peerId,
          peerKind,
          guildId: msg.guild?.id,
          body: msg.content ?? "",
          id: msg.id,
          timestamp: msg.createdTimestamp,
        };
        await ctx.onInbound(inbound);
      });
      await client.login(token);
    },
    async stop() {
      if (client) {
        client.destroy();
        client = null;
      }
    },
    async send(message: OutboundMessage) {
      if (!client) return;
      const channelId = message.to.includes(":") ? message.to.split(":")[1] : message.to;
      const channel = await client.channels.fetch(channelId).catch(() => null);
      const ch = channel as import("discord.js").TextChannel | null;
      if (ch?.isTextBased()) await ch.send(message.body);
    },
  };
}

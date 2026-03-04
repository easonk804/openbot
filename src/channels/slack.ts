/**
 * Slack channel adapter (Socket Mode). Needs config.channels.slack.appToken + botToken.
 */

import type { ChannelAdapter, ChannelContext, InboundMessage, OutboundMessage } from "./base.js";

function getTokens(config: Record<string, unknown>): { appToken?: string; token?: string } | null {
  const appToken = typeof config.appToken === "string" ? config.appToken.trim() : undefined;
  const token = typeof config.botToken === "string" ? config.botToken.trim() : (typeof config.token === "string" ? config.token.trim() : undefined);
  if (!appToken && !token) return null;
  return { appToken: appToken || undefined, token: token || undefined };
}

export async function createSlackAdapter(
  channelId: string,
  config: Record<string, unknown>,
): Promise<ChannelAdapter | null> {
  const tokens = getTokens(config);
  if (!tokens?.appToken || !tokens?.token) return null;

  let app: import("@slack/bolt").App | null = null;

  return {
    async start(ctx: ChannelContext) {
      const { App } = await import("@slack/bolt");
      app = new App({
        socketMode: true,
        appToken: tokens.appToken,
        token: tokens.token,
      });
      app.message(
        // @ts-expect-error Bolt message handler types are complex; we use args.message
        async (args: { message?: Record<string, unknown> }) => {
        const message = args.message as { subtype?: string; text?: string; ts?: string; channel?: string; thread_ts?: string; team?: string };
        if (message?.subtype === "bot_message") return;
        const threadTs = message.thread_ts ?? message.ts;
        const peerKind = message.thread_ts ? "channel" : "dm";
        const peerId = (message.channel ?? "") + (threadTs ? `:${threadTs}` : "");
        const inbound: InboundMessage = {
          channelId,
          peer: peerId,
          peerKind,
          teamId: message.team,
          body: message.text ?? "",
          id: message.ts,
          timestamp: message.ts ? Number.parseFloat(message.ts) * 1000 : undefined,
        };
        await ctx.onInbound(inbound);
      }
      );
      await app.start();
    },
    async stop() {
      if (app) {
        await app.stop();
        app = null;
      }
    },
    async send(message: OutboundMessage) {
      if (!app) return;
      const [channelId, threadTs] = message.to.includes(":") ? message.to.split(":") : [message.to, undefined];
      await app.client.chat.postMessage({
        channel: channelId,
        text: message.body,
        thread_ts: threadTs,
      });
    },
  };
}

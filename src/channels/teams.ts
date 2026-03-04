import type { ChannelAdapter, ChannelContext, InboundMessage, OutboundMessage } from "./base.js";

export type TeamsAdapter = ChannelAdapter & {
  pushInbound(msg: InboundMessage): void;
};

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export async function createTeamsAdapter(
  channelId: string,
  config: Record<string, unknown>,
): Promise<TeamsAdapter | null> {
  const verifyToken = str(config.verifyToken || process.env.TEAMS_VERIFY_TOKEN);
  const outgoingWebhookUrl = str(config.outgoingWebhookUrl || process.env.TEAMS_WEBHOOK_URL);
  if (!verifyToken && !outgoingWebhookUrl) return null;

  let onInbound: ((msg: InboundMessage) => void | Promise<void>) | null = null;

  return {
    pushInbound(msg: InboundMessage) {
      if (onInbound) void onInbound(msg);
    },
    async start(ctx: ChannelContext) {
      onInbound = ctx.onInbound;
    },
    async stop() {
      onInbound = null;
    },
    async send(message: OutboundMessage) {
      if (!outgoingWebhookUrl) return;
      const res = await fetch(outgoingWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "message", text: message.body ?? "" }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Teams send failed: HTTP ${res.status} ${text}`.trim());
      }
    },
  };
}

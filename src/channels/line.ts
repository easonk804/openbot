import type { ChannelAdapter, ChannelContext, InboundMessage, OutboundMessage } from "./base.js";

export type LineAdapter = ChannelAdapter & {
  pushInbound(msg: InboundMessage): void;
};

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export async function createLineAdapter(
  channelId: string,
  config: Record<string, unknown>,
): Promise<LineAdapter | null> {
  const verifyToken = str(config.verifyToken || process.env.LINE_VERIFY_TOKEN);
  const outgoingWebhookUrl = str(config.outgoingWebhookUrl || process.env.LINE_WEBHOOK_URL);
  const accessToken = str(config.accessToken || process.env.LINE_ACCESS_TOKEN);

  if (!verifyToken && !outgoingWebhookUrl && !accessToken) return null;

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
      if (outgoingWebhookUrl) {
        const res = await fetch(outgoingWebhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ to: message.to, text: message.body ?? "" }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`LINE send failed: HTTP ${res.status} ${text}`.trim());
        }
        return;
      }

      if (!accessToken) return;
      const endpoint = "https://api.line.me/v2/bot/message/push";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          to: message.to,
          messages: [{ type: "text", text: message.body ?? "" }],
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`LINE send failed: HTTP ${res.status} ${text}`.trim());
      }
    },
  };
}

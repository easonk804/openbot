import type { ChannelAdapter, ChannelContext, InboundMessage, OutboundMessage } from "./base.js";

export type FeishuAdapter = ChannelAdapter & {
  pushInbound(msg: InboundMessage): void;
};

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export async function createFeishuAdapter(
  channelId: string,
  config: Record<string, unknown>,
): Promise<FeishuAdapter | null> {
  const verifyToken = str(config.verifyToken || process.env.FEISHU_VERIFY_TOKEN);
  const outgoingWebhookUrl = str(config.outgoingWebhookUrl || process.env.FEISHU_WEBHOOK_URL);
  const appId = str(config.appId || process.env.FEISHU_APP_ID);
  const appSecret = str(config.appSecret || process.env.FEISHU_APP_SECRET);

  // Feishu requires either webhook mode or bot API mode
  if (!verifyToken && !outgoingWebhookUrl && !(appId && appSecret)) return null;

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
          body: JSON.stringify({
            chat_id: message.to,
            msg_type: "text",
            content: { text: message.body ?? "" },
          }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`Feishu send failed: HTTP ${res.status} ${text}`.trim());
        }
        return;
      }

      // Bot API mode requires tenant_access_token (simplified here)
      if (!appId || !appSecret) return;
      const endpoint = "https://open.feishu.cn/open-apis/message/v4/send/";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${appSecret}`, // simplified; real impl needs token exchange
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chat_id: message.to,
          msg_type: "text",
          content: { text: message.body ?? "" },
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Feishu send failed: HTTP ${res.status} ${text}`.trim());
      }
    },
  };
}

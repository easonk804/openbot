import type { ChannelAdapter, ChannelContext, InboundMessage, OutboundMessage } from "./base.js";

export type SignalAdapter = ChannelAdapter & {
  pushInbound(msg: InboundMessage): void;
};

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export async function createSignalAdapter(
  channelId: string,
  config: Record<string, unknown>,
): Promise<SignalAdapter | null> {
  const verifyToken = str(config.verifyToken || process.env.SIGNAL_VERIFY_TOKEN);
  const outgoingWebhookUrl = str(config.outgoingWebhookUrl || process.env.SIGNAL_WEBHOOK_URL);
  const signalApiUrl = str(config.apiUrl || process.env.SIGNAL_API_URL);
  const signalAccount = str(config.account || process.env.SIGNAL_ACCOUNT);

  if (!verifyToken && !outgoingWebhookUrl && !signalApiUrl) return null;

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
          body: JSON.stringify({ to: message.to, message: message.body ?? "" }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`Signal send failed: HTTP ${res.status} ${text}`.trim());
        }
        return;
      }

      if (!signalApiUrl) return;
      const endpoint = signalApiUrl.replace(/\/$/, "") + "/v2/send";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          number: signalAccount || undefined,
          recipients: [message.to],
          message: message.body ?? "",
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Signal send failed: HTTP ${res.status} ${text}`.trim());
      }
    },
  };
}

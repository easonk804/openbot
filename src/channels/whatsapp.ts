/**
 * WhatsApp adapter (Cloud API).
 * - Outbound: Graph API /<phoneNumberId>/messages
 * - Inbound: gateway webhook calls pushInbound(...)
 */

import type { ChannelAdapter, ChannelContext, InboundMessage, OutboundMessage } from "./base.js";

export type WhatsAppChannelAdapter = ChannelAdapter & {
  pushInbound(msg: InboundMessage): void;
};

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export async function createWhatsAppAdapter(
  channelId: string,
  config: Record<string, unknown>,
): Promise<WhatsAppChannelAdapter | null> {
  const accessToken = str(config.accessToken || process.env.WHATSAPP_ACCESS_TOKEN);
  const phoneNumberId = str(config.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID);
  const apiVersion = str(config.apiVersion) || "v21.0";
  if (!accessToken || !phoneNumberId) return null;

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
      const to = str(message.to);
      if (!to) return;
      const res = await fetch(
        `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to,
            type: "text",
            text: { body: message.body ?? "" },
          }),
        },
      );
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`WhatsApp send failed: HTTP ${res.status} ${text}`.trim());
      }
    },
  };
}

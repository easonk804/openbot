import type { ChannelAdapter, ChannelContext, InboundMessage, OutboundMessage } from "./base.js";

export type MatrixAdapter = ChannelAdapter & {
  pushInbound(msg: InboundMessage): void;
};

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export async function createMatrixAdapter(
  channelId: string,
  config: Record<string, unknown>,
): Promise<MatrixAdapter | null> {
  const outgoingWebhookUrl = str(config.outgoingWebhookUrl || process.env.MATRIX_WEBHOOK_URL);
  const homeserverUrl = str(config.homeserverUrl || process.env.MATRIX_HOMESERVER_URL);
  const accessToken = str(config.accessToken || process.env.MATRIX_ACCESS_TOKEN);
  const roomId = str(config.roomId || process.env.MATRIX_ROOM_ID);
  const verifyToken = str(config.verifyToken || process.env.MATRIX_VERIFY_TOKEN);

  const hasMatrixApi = !!(homeserverUrl && accessToken && roomId);
  if (!verifyToken && !outgoingWebhookUrl && !hasMatrixApi) return null;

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
          body: JSON.stringify({ text: message.body ?? "" }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`Matrix send failed: HTTP ${res.status} ${text}`.trim());
        }
        return;
      }

      if (!hasMatrixApi) return;
      const txn = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      const res = await fetch(
        `${homeserverUrl.replace(/\/$/, "")}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${txn}`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ msgtype: "m.text", body: message.body ?? "" }),
        },
      );
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Matrix send failed: HTTP ${res.status} ${text}`.trim());
      }
    },
  };
}

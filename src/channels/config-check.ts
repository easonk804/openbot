export type ChannelConfigCheck = {
  id: string;
  configured: boolean;
  reason: string;
  missing: string[];
};

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function hasAll(cfg: Record<string, unknown>, keys: string[]): boolean {
  return keys.every((key) => str(cfg[key]).length > 0);
}

function hasAny(cfg: Record<string, unknown>, keys: string[]): boolean {
  return keys.some((key) => str(cfg[key]).length > 0);
}

function buildResult(args: {
  id: string;
  configured: boolean;
  reason?: string;
  missing?: string[];
}): ChannelConfigCheck {
  return {
    id: args.id,
    configured: args.configured,
    reason: args.reason ?? (args.configured ? "configured" : "missing required config"),
    missing: args.configured ? [] : (args.missing ?? []),
  };
}

export function assessChannelConfig(
  channelId: string,
  channelCfg: Record<string, unknown>,
): ChannelConfigCheck {
  const id = channelId.trim().toLowerCase();

  if (id === "whatsapp") {
    const configured = hasAll(channelCfg, ["accessToken", "phoneNumberId"]);
    return buildResult({
      id,
      configured,
      reason: configured
        ? "configured"
        : "requires accessToken + phoneNumberId (or env WHATSAPP_ACCESS_TOKEN/WHATSAPP_PHONE_NUMBER_ID)",
      missing: configured ? [] : ["accessToken", "phoneNumberId"],
    });
  }

  if (id === "googlechat") {
    const configured = hasAny(channelCfg, ["verifyToken", "outgoingWebhookUrl"]);
    return buildResult({
      id,
      configured,
      reason: configured ? "configured" : "requires verifyToken or outgoingWebhookUrl",
      missing: configured ? [] : ["verifyToken|outgoingWebhookUrl"],
    });
  }

  if (id === "teams") {
    const configured = hasAny(channelCfg, ["verifyToken", "outgoingWebhookUrl"]);
    return buildResult({
      id,
      configured,
      reason: configured ? "configured" : "requires verifyToken or outgoingWebhookUrl",
      missing: configured ? [] : ["verifyToken|outgoingWebhookUrl"],
    });
  }

  if (id === "matrix") {
    const configured =
      hasAny(channelCfg, ["verifyToken", "outgoingWebhookUrl"]) ||
      hasAll(channelCfg, ["homeserverUrl", "accessToken", "roomId"]);
    return buildResult({
      id,
      configured,
      reason: configured
        ? "configured"
        : "requires verifyToken/outgoingWebhookUrl OR homeserverUrl+accessToken+roomId",
      missing: configured ? [] : ["verifyToken|outgoingWebhookUrl", "homeserverUrl+accessToken+roomId"],
    });
  }

  if (id === "signal") {
    const configured = hasAny(channelCfg, ["verifyToken", "outgoingWebhookUrl", "apiUrl"]);
    return buildResult({
      id,
      configured,
      reason: configured ? "configured" : "requires verifyToken, outgoingWebhookUrl, or apiUrl",
      missing: configured ? [] : ["verifyToken|outgoingWebhookUrl|apiUrl"],
    });
  }

  if (id === "line") {
    const configured =
      hasAny(channelCfg, ["verifyToken", "outgoingWebhookUrl"]) ||
      hasAll(channelCfg, ["accessToken"]);
    return buildResult({
      id,
      configured,
      reason: configured
        ? "configured"
        : "requires verifyToken/outgoingWebhookUrl OR accessToken (LINE Messaging API)",
      missing: configured ? [] : ["verifyToken|outgoingWebhookUrl|accessToken"],
    });
  }

  if (id === "feishu") {
    const configured =
      hasAny(channelCfg, ["verifyToken", "outgoingWebhookUrl"]) ||
      hasAll(channelCfg, ["appId", "appSecret"]);
    return buildResult({
      id,
      configured,
      reason: configured
        ? "configured"
        : "requires verifyToken/outgoingWebhookUrl OR appId+appSecret (Feishu Bot)",
      missing: configured ? [] : ["verifyToken|outgoingWebhookUrl", "appId+appSecret"],
    });
  }

  const configured = hasAny(channelCfg, ["token", "botToken", "appToken"]);
  return buildResult({
    id,
    configured,
    reason: configured ? "configured" : "requires token, botToken, or appToken",
    missing: configured ? [] : ["token|botToken|appToken"],
  });
}

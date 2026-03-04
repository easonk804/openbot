import type { ChannelAdapter } from "./base.js";
import { createTelegramAdapter } from "./telegram.js";
import { createSlackAdapter } from "./slack.js";
import { createDiscordAdapter } from "./discord.js";
import { createWhatsAppAdapter } from "./whatsapp.js";
import { createGoogleChatAdapter } from "./googlechat.js";
import { createTeamsAdapter } from "./teams.js";
import { createMatrixAdapter } from "./matrix.js";
import { createSignalAdapter } from "./signal.js";
import { createLineAdapter } from "./line.js";
import { createFeishuAdapter } from "./feishu.js";

export type ChannelAdapterLoader = (
  channelId: string,
  channelCfg: Record<string, unknown>,
) => Promise<ChannelAdapter | null>;

const loaders = new Map<string, ChannelAdapterLoader>();

function normalizeChannelId(channelId: string): string {
  return channelId.trim().toLowerCase();
}

export function registerChannelAdapterLoader(
  channelId: string,
  loader: ChannelAdapterLoader,
): void {
  const key = normalizeChannelId(channelId);
  if (!key) return;
  loaders.set(key, loader);
}

export function hasChannelAdapterLoader(channelId: string): boolean {
  return loaders.has(normalizeChannelId(channelId));
}

export function listChannelAdapterLoaders(): string[] {
  return Array.from(loaders.keys()).sort();
}

export function resetChannelAdapterLoaders(): void {
  loaders.clear();
}

export async function loadChannelAdapterFromRegistry(
  channelId: string,
  channelCfg: unknown,
): Promise<ChannelAdapter | null> {
  const key = normalizeChannelId(channelId);
  const cfg = channelCfg as Record<string, unknown>;
  const loader = loaders.get(key);
  if (!loader) return null;
  return await loader(key, cfg);
}

export function registerBuiltinChannelAdapterLoaders(): void {
  if (!hasChannelAdapterLoader("telegram")) {
    registerChannelAdapterLoader("telegram", createTelegramAdapter);
  }
  if (!hasChannelAdapterLoader("slack")) {
    registerChannelAdapterLoader("slack", createSlackAdapter);
  }
  if (!hasChannelAdapterLoader("discord")) {
    registerChannelAdapterLoader("discord", createDiscordAdapter);
  }
  if (!hasChannelAdapterLoader("whatsapp")) {
    registerChannelAdapterLoader("whatsapp", createWhatsAppAdapter);
  }
  if (!hasChannelAdapterLoader("googlechat")) {
    registerChannelAdapterLoader("googlechat", createGoogleChatAdapter);
  }
  if (!hasChannelAdapterLoader("teams")) {
    registerChannelAdapterLoader("teams", createTeamsAdapter);
  }
  if (!hasChannelAdapterLoader("matrix")) {
    registerChannelAdapterLoader("matrix", createMatrixAdapter);
  }
  if (!hasChannelAdapterLoader("signal")) {
    registerChannelAdapterLoader("signal", createSignalAdapter);
  }
  if (!hasChannelAdapterLoader("line")) {
    registerChannelAdapterLoader("line", createLineAdapter);
  }
  if (!hasChannelAdapterLoader("feishu")) {
    registerChannelAdapterLoader("feishu", createFeishuAdapter);
  }
}

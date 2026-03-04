/**
 * Channel health tracking: monitors success rates, recent failures, and config issues.
 */

export type ChannelHealthStatus = {
  channelId: string;
  total: number;
  success: number;
  error: number;
  successRate: number;
  lastErrorAt?: number;
  lastError?: string;
  lastSuccessAt?: number;
  configMissing: string[];
  configOk: boolean;
};

const healthMap = new Map<string, ChannelHealthStatus>();

function getOrCreate(channelId: string): ChannelHealthStatus {
  let h = healthMap.get(channelId);
  if (!h) {
    h = {
      channelId,
      total: 0,
      success: 0,
      error: 0,
      successRate: 0,
      configMissing: [],
      configOk: false,
    };
    healthMap.set(channelId, h);
  }
  return h;
}

export function recordChannelSuccess(channelId: string): void {
  const h = getOrCreate(channelId);
  h.total++;
  h.success++;
  h.successRate = Math.round((h.success / h.total) * 100);
  h.lastSuccessAt = Date.now();
}

export function recordChannelError(channelId: string, error: string): void {
  const h = getOrCreate(channelId);
  h.total++;
  h.error++;
  h.successRate = Math.round((h.success / h.total) * 100);
  h.lastErrorAt = Date.now();
  h.lastError = error.slice(0, 200);
}

export function updateChannelConfigStatus(
  channelId: string,
  configOk: boolean,
  missing: string[],
): void {
  const h = getOrCreate(channelId);
  h.configOk = configOk;
  h.configMissing = missing;
}

export function getChannelHealth(channelId: string): ChannelHealthStatus | undefined {
  return healthMap.get(channelId);
}

export function listChannelHealth(): ChannelHealthStatus[] {
  return Array.from(healthMap.values()).sort((a, b) => a.channelId.localeCompare(b.channelId));
}

export function resetChannelHealth(): void {
  healthMap.clear();
}

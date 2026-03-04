/**
 * Lightweight DM pairing/allowlist store.
 * Persisted JSON file for cross-restart safety.
 */

import fs from "node:fs/promises";
import path from "node:path";

export type PairingPolicy = "open" | "allowlist" | "pairing" | "closed" | "disabled";

type PendingPair = {
  channelId: string;
  peer: string;
  code: string;
  createdAt: number;
};

export type PendingPairView = {
  channelId: string;
  peer: string;
  code: string;
  createdAt: number;
};

type PairingStore = {
  approved: Record<string, string[]>;
  pending: PendingPair[];
};

const DEFAULT_STORE: PairingStore = { approved: {}, pending: [] };

function normalize(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

async function readStore(storePath: string): Promise<PairingStore> {
  const raw = await fs.readFile(storePath, "utf-8").catch(() => "");
  if (!raw.trim()) return structuredClone(DEFAULT_STORE);
  try {
    const parsed = JSON.parse(raw) as Partial<PairingStore>;
    const approved = parsed.approved && typeof parsed.approved === "object" ? parsed.approved : {};
    const pending = Array.isArray(parsed.pending) ? parsed.pending : [];
    return {
      approved: Object.fromEntries(
        Object.entries(approved).map(([k, v]) => [normalize(k), Array.isArray(v) ? v.map((x) => normalize(String(x))).filter(Boolean) : []]),
      ),
      pending: pending
        .map((p) => ({
          channelId: normalize((p as PendingPair).channelId),
          peer: normalize((p as PendingPair).peer),
          code: String((p as PendingPair).code ?? "").trim(),
          createdAt: Number((p as PendingPair).createdAt) || 0,
        }))
        .filter((p) => p.channelId && p.peer && p.code),
    };
  } catch {
    return structuredClone(DEFAULT_STORE);
  }
}

async function saveStore(storePath: string, store: PairingStore): Promise<void> {
  await fs.mkdir(path.dirname(storePath), { recursive: true });
  await fs.writeFile(storePath, JSON.stringify(store, null, 2), "utf-8");
}

function randomCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

const storeLocks = new Map<string, Promise<void>>();

async function withStoreLock<T>(storePath: string, fn: () => Promise<T>): Promise<T> {
  const prev = storeLocks.get(storePath) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  storeLocks.set(storePath, next.then(() => undefined, () => undefined));
  return await next;
}

export async function isPeerAllowed(params: {
  storePath: string;
  channelId: string;
  peer: string;
  staticAllowList?: string[];
}): Promise<boolean> {
  const channelId = normalize(params.channelId);
  const peer = normalize(params.peer);
  if (!channelId || !peer) return false;
  const staticAllow = (params.staticAllowList ?? []).map((x) => normalize(x));
  if (staticAllow.includes("*") || staticAllow.includes(peer)) return true;

  const store = await readStore(params.storePath);
  const approved = store.approved[channelId] ?? [];
  return approved.includes("*") || approved.includes(peer);
}

export async function ensurePairCode(params: {
  storePath: string;
  channelId: string;
  peer: string;
  ttlSec?: number;
}): Promise<string> {
  const ttlMs = Math.max(30, Number(params.ttlSec) || 900) * 1000;
  const channelId = normalize(params.channelId);
  const peer = normalize(params.peer);
  if (!channelId || !peer) return "";

  return withStoreLock(params.storePath, async () => {
    const store = await readStore(params.storePath);
    const now = Date.now();
    store.pending = store.pending.filter((p) => now - p.createdAt <= ttlMs);

    const existing = store.pending.find((p) => p.channelId === channelId && p.peer === peer);
    if (existing) {
      await saveStore(params.storePath, store);
      return existing.code;
    }

    const code = randomCode();
    store.pending.push({ channelId, peer, code, createdAt: now });
    await saveStore(params.storePath, store);
    return code;
  });
}

export async function approvePairCode(params: {
  storePath: string;
  channelId: string;
  code: string;
}): Promise<{ ok: boolean; peer?: string; reason?: string }> {
  const channelId = normalize(params.channelId);
  const code = String(params.code ?? "").trim();
  if (!channelId || !code) return { ok: false, reason: "channelId/code required" };

  return withStoreLock(params.storePath, async () => {
    const store = await readStore(params.storePath);
    const idx = store.pending.findIndex((p) => p.channelId === channelId && p.code === code);
    if (idx < 0) return { ok: false, reason: "code not found" };

    const pending = store.pending[idx]!;
    store.pending.splice(idx, 1);
    const set = new Set(store.approved[channelId] ?? []);
    set.add(pending.peer);
    store.approved[channelId] = Array.from(set);
    await saveStore(params.storePath, store);
    return { ok: true, peer: pending.peer };
  });
}

export async function getPairingStats(storePath: string): Promise<{ pending: number; approved: number }> {
  const store = await readStore(storePath);
  const approved = Object.values(store.approved).reduce((sum, peers) => sum + peers.length, 0);
  return { pending: store.pending.length, approved };
}

export async function listPendingPairCodes(params: {
  storePath: string;
  channelId?: string;
}): Promise<PendingPairView[]> {
  const store = await readStore(params.storePath);
  const channelId = normalize(params.channelId);
  return store.pending
    .filter((p) => (!channelId ? true : p.channelId === channelId))
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((p) => ({
      channelId: p.channelId,
      peer: p.peer,
      code: p.code,
      createdAt: p.createdAt,
    }));
}

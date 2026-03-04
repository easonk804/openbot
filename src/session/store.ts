/**
 * Session store: JSONL persistence with pruning (execution doc §4.3, M2).
 * Each session: sessions/<safeKey>.jsonl. Pruning by maxMessagesPerSession / maxTokensPerSession.
 */

import fs from "node:fs/promises";
import path from "node:path";

export type SessionMessage = {
  role: "user" | "assistant" | "system";
  content: string;
  timestamp?: number;
};

export type SessionStoreOptions = {
  maxMessages?: number;
  maxTokensPerSession?: number;
  sessionsDir?: string;
};

const DEFAULT_MAX_MESSAGES = 50;
const DEFAULT_SESSIONS_DIR = "sessions";
const sessionCache = new Map<string, SessionMessage[]>();
const sessionLocks = new Map<string, Promise<void>>();

/** Safe filename: replace ':' and path chars, lowercase */
function sessionKeyToFilename(sessionKey: string): string {
  const key = sessionKey.trim().toLowerCase();
  if (!key) return "";
  return key.replace(/[:/\\]/g, "_") + ".jsonl";
}

function getSessionsDir(options?: SessionStoreOptions): string {
  const dir = options?.sessionsDir ?? path.join(process.cwd(), DEFAULT_SESSIONS_DIR);
  return path.resolve(dir);
}

/** Rough token count: ~4 chars per token for English; use length/4 as proxy */
function estimateTokens(content: string): number {
  return Math.ceil((content ?? "").length / 4);
}

async function ensureSessionsDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

async function readJsonlLines(filePath: string): Promise<SessionMessage[]> {
  const raw = await fs.readFile(filePath, "utf-8").catch(() => "");
  const lines = raw.split("\n").filter((line) => line.trim());
  const out: SessionMessage[] = [];
  for (const line of lines) {
    try {
      const msg = JSON.parse(line) as SessionMessage;
      if (msg && typeof msg.role === "string" && typeof msg.content === "string") {
        out.push(msg);
      }
    } catch {
      // skip malformed lines
    }
  }
  return out;
}

async function writeJsonlLines(filePath: string, messages: SessionMessage[]): Promise<void> {
  const lines = messages.map((m) => JSON.stringify(m));
  await fs.writeFile(filePath, lines.join("\n") + (lines.length ? "\n" : ""), "utf-8");
}

async function withSessionFileLock<T>(filePath: string, fn: () => Promise<T>): Promise<T> {
  const prev = sessionLocks.get(filePath) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const lock = prev.then(() => gate);
  sessionLocks.set(filePath, lock);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (sessionLocks.get(filePath) === lock) {
      sessionLocks.delete(filePath);
    }
  }
}

function pruneMessages(
  messages: SessionMessage[],
  maxMessages: number,
  maxTokens?: number,
): SessionMessage[] {
  let out = messages;
  if (out.length > maxMessages) {
    out = out.slice(-maxMessages);
  }
  if (maxTokens != null && maxTokens > 0) {
    let total = 0;
    const trimmed: SessionMessage[] = [];
    for (let i = out.length - 1; i >= 0; i--) {
      const msg = out[i]!;
      total += estimateTokens(msg.content);
      if (total > maxTokens && trimmed.length > 0) break;
      trimmed.unshift(msg);
    }
    out = trimmed;
  }
  return out;
}

export async function appendMessages(
  sessionKey: string,
  messages: SessionMessage[],
  maxMessages: number = DEFAULT_MAX_MESSAGES,
  options?: SessionStoreOptions,
): Promise<void> {
  const key = sessionKey.trim().toLowerCase();
  if (!key || messages.length === 0) return;

  const dir = getSessionsDir(options);
  await ensureSessionsDir(dir);
  const filename = sessionKeyToFilename(key);
  if (!filename) return;
  const filePath = path.join(dir, filename);

  const maxMsgs = options?.maxMessages ?? maxMessages;
  const maxTokens = options?.maxTokensPerSession ?? undefined;

  await withSessionFileLock(filePath, async () => {
    const existing = sessionCache.get(filePath) ?? (await readJsonlLines(filePath));
    const combined = [...existing, ...messages];
    const pruned = pruneMessages(combined, maxMsgs, maxTokens);
    await writeJsonlLines(filePath, pruned);
    sessionCache.set(filePath, pruned);
  });
}

export async function getRecentMessages(
  sessionKey: string,
  limit: number = DEFAULT_MAX_MESSAGES,
  options?: SessionStoreOptions,
): Promise<SessionMessage[]> {
  const key = sessionKey.trim().toLowerCase();
  if (!key) return [];

  const dir = getSessionsDir(options);
  const filePath = path.join(dir, sessionKeyToFilename(key));
  return await withSessionFileLock(filePath, async () => {
    const messages = sessionCache.get(filePath) ?? (await readJsonlLines(filePath));
    sessionCache.set(filePath, messages);
    return messages.slice(-limit);
  });
}

export async function clearSession(
  sessionKey: string,
  options?: SessionStoreOptions,
): Promise<void> {
  const key = sessionKey.trim().toLowerCase();
  if (!key) return;

  const dir = getSessionsDir(options);
  const filePath = path.join(dir, sessionKeyToFilename(key));
  await withSessionFileLock(filePath, async () => {
    sessionCache.delete(filePath);
    await fs.unlink(filePath).catch(() => {});
  });
}

export async function listSessionKeys(options?: SessionStoreOptions): Promise<string[]> {
  const dir = getSessionsDir(options);
  await ensureSessionsDir(dir);
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".jsonl"))
    .map((entry) => entry.name.slice(0, -6))
    .sort();
}

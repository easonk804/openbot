const sessionRunLocks = new Map<string, Promise<void>>();

function normalizeSessionKey(sessionKey: string): string {
  return sessionKey.trim().toLowerCase();
}

export async function runInSessionQueue<T>(
  sessionKey: string,
  fn: () => Promise<T>,
): Promise<T> {
  const key = normalizeSessionKey(sessionKey);
  if (!key) {
    return await fn();
  }

  const prev = sessionRunLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const lock = prev.then(() => gate, () => gate);
  sessionRunLocks.set(key, lock);

  await prev.catch(() => undefined);
  try {
    return await fn();
  } finally {
    release();
    if (sessionRunLocks.get(key) === lock) {
      sessionRunLocks.delete(key);
    }
  }
}

export function getSessionQueueSize(): number {
  return sessionRunLocks.size;
}

export function resetSessionRunQueue(): void {
  sessionRunLocks.clear();
}

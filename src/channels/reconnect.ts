/**
 * Generic reconnect/backoff for channel adapters (execution doc §4.2).
 */

export type ReconnectOptions = {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  backoffFactor?: number;
};

const DEFAULT_OPTIONS: Required<ReconnectOptions> = {
  maxRetries: 10,
  initialDelayMs: 1000,
  maxDelayMs: 60_000,
  backoffFactor: 2,
};

export async function withRetry<T>(
  fn: () => Promise<T>,
  options?: ReconnectOptions,
  onRetry?: (err: Error, attempt: number) => void,
): Promise<T> {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  let lastErr: Error | undefined;
  let delay = opts.initialDelayMs;
  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < opts.maxRetries) {
        onRetry?.(lastErr, attempt + 1);
        await sleep(delay);
        delay = Math.min(delay * opts.backoffFactor, opts.maxDelayMs);
      } else {
        throw lastErr;
      }
    }
  }
  throw lastErr ?? new Error("Retry failed");
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
